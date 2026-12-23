import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { activateAttributionOnRecognition, createOrReusePaymentIntent, readPartnerReviewBalance, withTransaction, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { createFakePaymentProvider, type FakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { serializePaymentPurchase } from '../../apps/api/src/payments/purchase.js';
import { buildServer } from '../../apps/api/src/server.js';
import { reconcileKnownPaymentIntents } from '../../apps/api/src/billing/reconcile.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

let pool: DbPool, app: FastifyInstance, payments: FakePaymentProvider;
const origin = 'https://tarelka.test', logger = createLogger({ service: 'p3-fixture', sink: () => undefined });
const applications: FastifyInstance[] = [];
let sequence = 880000;
beforeAll(async () => { pool = await migratedPool('n4-p3-writers'); });
beforeEach(async () => {
  await truncateAll(pool); payments = createFakePaymentProvider();
  app = buildServer({ pool, payments, logger, ownerTelegramUserIds: [42],
    config: testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }) });
  await app.ready(); applications.push(app);
});
afterEach(async () => { while (applications.length) await applications.pop()!.close(); });
afterAll(async () => { await pool.end(); });
export async function actor(telegram = String(++sequence)) {
  const accountId = (await pool.query<{ id: string }>('INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id',[telegram])).rows[0]!.id;
  const token = randomBytes(32).toString('base64url');
  const sessionId = (await pool.query<{ id: string }>(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
    VALUES($1,$2,'198.18.30.0/24',clock_timestamp()+interval '7 days') RETURNING id`,[accountId,createHash('sha256').update(token).digest('hex')])).rows[0]!.id;
  return { accountId,token,sessionId };
}
async function affiliate(buyer: Awaited<ReturnType<typeof actor>>, partnerAccount?: string) {
  const partnerId = (await pool.query<{ id: string }>("INSERT INTO partner(display_name,contact,account_id) VALUES('Synthetic','fixture@example.test',$1) RETURNING id",[partnerAccount ?? null])).rows[0]!.id;
  const codeId = (await pool.query<{ id: string }>('INSERT INTO partner_code(partner_id,code) VALUES($1,$2) RETURNING id',[partnerId,`P3${++sequence}`])).rows[0]!.id;
  await pool.query("INSERT INTO attribution(device_session_id,partner_code_id,status,source) VALUES($1,$2,'activated','explicit')",[buyer.sessionId,codeId]);
  return partnerId;
}
function checkout(token: string,key = randomUUID(),email = 'Buyer@example.test',server = app) {
  return server.inject({ method:'POST',url:'/api/v1/subscription/checkout',headers:{origin},cookies:{n4_session:token},payload:{idempotency_key:key,receipt_email:email} });
}
async function known(buyer: Awaited<ReturnType<typeof actor>>, amount = 1000, remoteAmount = amount, aged = false) {
  const id = randomUUID(), purchase = serializePaymentPurchase({orderId:id,amountMinor:amount,periodDays:30,description:'Synthetic Pro',appOrigin:origin,receiptEmail:'Buyer@example.test',profile:payments.receiptProfile});
  if (!aged) await createOrReusePaymentIntent(pool,{id,accountId:buyer.accountId,idempotencyKey:randomUUID(),priceMinor:amount,identity:payments.identity,purchase});
  else await pool.query(`INSERT INTO payment_intent(id,created_at,account_id,idempotency_key,price_minor,snapshot_version,provider,environment,period_days,description,receipt_snapshot,return_url,provider_request_version,provider_request_bytes,request_fingerprint)
    VALUES($1,clock_timestamp()-interval '21 days',$2,$3,$4,1,'fake','fake',30,$5,$6,$7,1,$8,$9)`,[id,buyer.accountId,randomUUID(),amount,purchase.description,JSON.stringify(purchase.receipt),purchase.returnUrl,Buffer.from(purchase.providerRequestBytes),createHash('sha256').update(JSON.stringify(['billing-contact-v1','Buyer@example.test'])).digest('hex')]);
  let remote = await payments.createPayment({orderId:id,amountMinor:remoteAmount,returnUrl:purchase.returnUrl,description:purchase.description});
  if (aged) {remote={...remote,paidAt:new Date(Date.now()-20*86400000).toISOString()};payments.__state.payments.set(remote.id,remote);}
  return {id,remote,purchase};
}
function deliver(id: string,refundId?:string) {
  return app.inject({method:'POST',url:'/api/v1/webhooks/payments/fake',headers:{'content-type':'application/json'},payload:Buffer.from(payments.notificationFor(id,refundId?'refund_succeeded':'payment_succeeded',refundId))});
}
async function paymentRow(intent:string) {return (await pool.query('SELECT * FROM payment WHERE intent_id=$1',[intent])).rows[0]!;}
async function reviews(ownerToken:string) {return app.inject({url:'/api/v1/admin/refund-reviews',cookies:{n4_session:ownerToken}});}
function resolve(ownerToken:string,row:Record<string,unknown>,target:number,key:string=randomUUID(),extra:Record<string,unknown>={}) {
  return app.inject({method:'POST',url:`/api/v1/admin/refund-reviews/${row.payment_id}/resolve`,cookies:{n4_session:ownerToken},headers:{origin},payload:{idempotency_key:key,expected_refund_version:row.refund_version,entitlement_action:'preserve',expected_end:row.expected_end,new_end:null,target_clawback_minor:target,evidence_ref:'fixture-reviewed',...extra}});
}
describe('Payments P3 actual checkout, application and owner review',()=>{
  it('links one owner-issued code to activation, demo checkout and a reviewed partial refund', async () => {
    const owner = await actor('42'), partner = await actor(), buyer = await actor();
    const post = (token: string, url: string, payload: Record<string, unknown> = {}) =>
      app.inject({ method: 'POST', url, cookies: { n4_session: token }, headers: { origin }, payload });
    const get = (url: string) => app.inject({ method: 'GET', url, cookies: { n4_session: partner.token } });
    const created = await post(owner.token, '/api/v1/admin/partners', {
      display_name: 'Synthetic partner', contact: 'partner@example.test', request_id: randomUUID(),
    });
    expect(created.statusCode).toBe(201);
    const { partner_id, code } = created.json().data;
    const invitation = await post(owner.token, `/api/v1/admin/partners/${partner_id}/invites`);
    expect(invitation.statusCode).toBe(201);
    const invite = { token: new URL(invitation.json().data.url).pathname.split('/').at(-1) };
    expect((await post(partner.token, '/api/v1/partner/enroll', invite)).statusCode).toBe(200);
    expect((await post(buyer.token, '/api/v1/partner/enroll', invite)).statusCode).toBe(410);
    const earnings = '/api/v1/partner/earnings';
    const link = (await get(earnings)).json().data.referral_links[0].referral_url;
    expect(link).toBe(`${origin}/r/${code}`);
    const applied = await post(buyer.token, '/api/v1/codes/apply', {
      code: new URL(link).pathname.split('/').at(-1), source: 'deeplink',
    });
    expect(applied.statusCode).toBe(200);
    const activation = await withTransaction(pool, db => activateAttributionOnRecognition(db, buyer.sessionId));
    expect(activation.outcome).toBe('activated');

    const purchase = await checkout(buyer.token);
    expect(purchase.json().data).toMatchObject({ mode: 'fake', payment_state: 'paid', fulfillment_state: 'granted' });
    const remote = await payments.getPaymentByOrder(purchase.json().data.intent_id);
    const history = (await get(earnings)).json().data.entries;
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ code, payment_kind: 'first', demo: true, kind: 'accrual' });
    expect(history[0].amount_minor).toBeGreaterThan(100);
    const refund = payments.refund(remote.id, 500);
    await deliver(remote.id, refund.id);
    await deliver(remote.id, refund.id);
    const entries = (await reviews(owner.token)).json().data.entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ refund_state: 'partial', refunded_minor: 500 });
    expect((await resolve(owner.token, entries[0], 100)).statusCode).toBe(201);
    const updated = (await get(earnings)).json().data;
    expect(updated.entries).toHaveLength(2);
    expect(updated.entries[0]).toMatchObject({ code, demo: true, kind: 'clawback', amount_minor: -100 });
    expect(updated.balance_minor).toBe(history[0].amount_minor - 100);

    // Demo operations stay visible in history but must not inflate live sales.
    const report = await get(`/api/v1/partner/report?window=all&code=${code}`);
    expect(report.json().data).toMatchObject({
      referral_visits: 1, activations: 1, new_accounts: 1, first_payments: 0, refunds: 0, accrued_minor: 0,
    });
  });

  it('TG billing contact creates one immutable purchase and completed fake checkout with no auth mutation',async()=>{
    const buyer=await actor(),key=randomUUID(),first=await checkout(buyer.token,key);
    expect(first.statusCode,first.body).toBe(200);expect(first.json().data).toMatchObject({payment_state:'paid',redirect_url:null,mode:'fake',fulfillment_state:'granted',receipt_registration:'succeeded'});
    const id=first.json().data.intent_id, before=(await pool.query('SELECT provider_request_bytes,return_url,price_minor FROM payment_intent WHERE id=$1',[id])).rows[0];
    expect((await checkout(buyer.token,key)).statusCode).toBe(200);expect((await checkout(buyer.token,key,'different@example.test')).statusCode).toBe(409);
    expect((await checkout(buyer.token)).statusCode).toBe(409);
    expect((await pool.query('SELECT email,email_verified_at FROM account WHERE id=$1',[buyer.accountId])).rows[0]).toEqual({email:null,email_verified_at:null});
    expect((await pool.query('SELECT provider_request_bytes,return_url,price_minor FROM payment_intent WHERE id=$1',[id])).rows[0]).toEqual(before);
    expect((await pool.query('SELECT count(*)::int AS n FROM payment')).rows[0]!.n).toBe(1);
    const other=await actor();expect((await app.inject({url:`/api/v1/subscription/intents/${id}`,cookies:{n4_session:other.token}})).statusCode).toBe(404);
    const status=await app.inject({url:`/api/v1/subscription/intents/${id}`,cookies:{n4_session:buyer.token}});expect(status.headers['cache-control']).toContain('no-store');expect(status.json().data.payment_state).toBe('paid');expect(status.body).not.toContain('Buyer@example.test');
  });
  it('same and different keys race into one immutable provider purchase and one entitlement',async()=>{
    const buyer=await actor(),key=randomUUID();let creates=0;const actual=payments.createAdmittedPayment.bind(payments);
    payments.createAdmittedPayment=async token=>{creates++;return actual(token);};
    const responses=await Promise.all([checkout(buyer.token,key),checkout(buyer.token,key)]);
    expect(responses.some(r=>r.statusCode===200)).toBe(true);expect(responses.every(r=>[200,409].includes(r.statusCode))).toBe(true);expect(creates).toBe(1);
    expect((await checkout(buyer.token,key)).statusCode).toBe(200);expect(creates).toBe(1);
    const second=await actor();await Promise.all([checkout(second.token),checkout(second.token)]);
    expect((await pool.query('SELECT count(*)::int AS n FROM payment_intent WHERE account_id=$1',[second.accountId])).rows[0]!.n).toBe(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM payment WHERE fulfillment_state='granted'")).rows[0]!.n).toBe(2);
  });
  it('strict Origin, body fields and receipt contact refuse before dispatch and preserve private early failures',async()=>{
    const buyer=await actor();let creates=0;const actual=payments.createAdmittedPayment.bind(payments);payments.createAdmittedPayment=async token=>{creates++;return actual(token);};
    const cross=await app.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:buyer.token},headers:{origin:'https://evil.test'},payload:{idempotency_key:'one',receipt_email:'a@b.test'}});expect(cross.statusCode).toBe(403);
    const extra=await app.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:buyer.token},headers:{origin},payload:{idempotency_key:'one',receipt_email:'a@b.test',return_url:'https://evil.test'}});expect(extra.statusCode).toBe(422);
    expect((await checkout(buyer.token,randomUUID(),'bad\r\ncontact@example.test')).statusCode).toBe(422);expect(creates).toBe(0);expect(cross.headers['cache-control']).toContain('no-store');
  });
  it('twenty verified success deliveries grant once, freeze first-paid once and never fabricate fee/net',async()=>{
    const buyer=await actor(),partner=await affiliate(buyer),purchase=await known(buyer);
    const results=await Promise.all(Array.from({length:20},()=>deliver(purchase.remote.id)));expect(results.every(r=>r.statusCode===200)).toBe(true);
    expect((await pool.query('SELECT count(*)::int AS n FROM payment_event')).rows[0]!.n).toBe(1);
    expect((await pool.query("SELECT amount_minor FROM commission_entry WHERE partner_id=$1 AND kind='accrual'",[partner])).rows).toEqual([{amount_minor:485}]);
    const end=(await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end;
    expect((await deliver(purchase.remote.id)).statusCode).toBe(200);expect((await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end).toEqual(end);
    expect((await pool.query('SELECT decision,partner_id FROM partner_first_paid_attribution')).rows).toEqual([{decision:'fixed',partner_id:partner}]);
  });
  it('amount mismatch blocks rights while unknown fee grants once with NULL facts and independent receipt state',async()=>{
    const mismatch=await actor(),bad=await known(mismatch,1000,1200);expect((await deliver(bad.remote.id)).statusCode).toBe(200);
    expect(await paymentRow(bad.id)).toMatchObject({gross_minor:1200,fulfillment_state:'blocked',review_reason:'amount_mismatch'});expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
    const buyer=await actor();await affiliate(buyer);const good=await known(buyer);payments.__state.payments.set(good.remote.id,{...good.remote,feeMinor:null,receiptRegistration:'pending'});
    expect((await deliver(good.remote.id)).statusCode).toBe(200);expect(await paymentRow(good.id)).toMatchObject({fee_minor:null,net_minor:null,fulfillment_state:'granted',needs_review:true,review_reason:'fee_missing',receipt_registration:'pending'});
    expect((await pool.query('SELECT id FROM commission_entry')).rowCount).toBe(0);
    payments.__state.payments.set(good.remote.id,{...good.remote,feeMinor:null,receiptRegistration:'succeeded'});await deliver(good.remote.id);
    payments.__state.payments.set(good.remote.id,{...good.remote,feeMinor:null,receiptRegistration:'pending'});await deliver(good.remote.id);
    expect((await paymentRow(good.id)).receipt_registration).toBe('succeeded');
  });
  it('a blocked amount mismatch cannot freeze attribution before the first correctly funded purchase',async()=>{
    const buyer=await actor(),bad=await known(buyer,1000,1200);
    expect((await deliver(bad.remote.id)).statusCode).toBe(200);
    expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
    expect((await pool.query('SELECT account_id FROM partner_first_paid_attribution WHERE account_id=$1',[buyer.accountId])).rowCount).toBe(0);
    const partner=await affiliate(buyer),good=await known(buyer);
    expect((await deliver(good.remote.id)).statusCode).toBe(200);
    const row=await paymentRow(good.id);
    expect(row.fulfillment_state).toBe('granted');
    expect((await pool.query('SELECT decision,partner_id,first_payment_id FROM partner_first_paid_attribution WHERE account_id=$1',[buyer.accountId])).rows)
      .toEqual([{decision:'fixed',partner_id:partner,first_payment_id:row.id}]);
    expect((await pool.query("SELECT amount_minor FROM commission_entry WHERE payment_id=$1 AND partner_id=$2 AND kind='accrual'",[row.id,partner])).rows).toEqual([{amount_minor:485}]);
    await deliver(bad.remote.id);
    expect((await pool.query('SELECT first_payment_id FROM partner_first_paid_attribution WHERE account_id=$1',[buyer.accountId])).rows[0]!.first_payment_id).toBe(row.id);
  });
  it('100+200+700 exact refunds stay held without automatic revoke/clawback; owner decisions append bounded deltas',async()=>{
    const buyer=await actor(),owner=await actor('42'),partner=await affiliate(buyer),purchase=await known(buyer,1000,1000,true);
    await deliver(purchase.remote.id);const before=(await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end;
    const r1=payments.refund(purchase.remote.id,100);await Promise.all([deliver(purchase.remote.id,r1.id),deliver(purchase.remote.id,r1.id)]);
    const r2=payments.refund(purchase.remote.id,200);await deliver(purchase.remote.id,r2.id);
    expect(await paymentRow(purchase.id)).toMatchObject({refund_total_minor:300,refund_state:'partial',status:'succeeded',fulfillment_state:'granted'});
    expect((await pool.query("SELECT id FROM commission_entry WHERE kind='clawback'")).rowCount).toBe(0);
    let rows=(await reviews(owner.token)).json().data.entries;expect(rows).toHaveLength(1);
    const balance=await withTransaction(pool,db=>readPartnerReviewBalance(db,partner,new Date()));expect(balance).toMatchObject({historicalBalanceMinor:485,heldForReviewMinor:485,payableMinor:0});
    expect((await resolve(owner.token,rows[0],100,'first-review')).statusCode).toBe(201);
    const r3=payments.refund(purchase.remote.id,700);await deliver(purchase.remote.id,r3.id);await deliver(purchase.remote.id);
    expect(await paymentRow(purchase.id)).toMatchObject({refund_total_minor:1000,refund_state:'full',status:'refunded'});
    expect((await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end).toEqual(before);
    expect((await resolve(owner.token,rows[0],100,'first-review')).statusCode).toBe(200);
    expect((await withTransaction(pool,db=>readPartnerReviewBalance(db,partner,new Date()))).heldForReviewMinor).toBe(385);
    rows=(await reviews(owner.token)).json().data.entries;
    expect((await resolve(owner.token,rows[0],485,'final-review')).statusCode).toBe(201);
    expect((await withTransaction(pool,db=>readPartnerReviewBalance(db,partner,new Date())))).toMatchObject({historicalBalanceMinor:0,heldForReviewMinor:0,payableMinor:0});
    expect((await pool.query("SELECT amount_minor FROM commission_entry WHERE kind='clawback' ORDER BY created_at,id")).rows.map(r=>r.amount_minor)).toEqual([-100,-385]);
  });
  it('refund-before-success is unfulfilled until a partial preserve resolution and full before-success never grants',async()=>{
    const owner=await actor('42'),buyer=await actor();await affiliate(buyer);const purchase=await known(buyer),refund=payments.refund(purchase.remote.id,100);
    expect((await deliver(purchase.remote.id,refund.id)).statusCode).toBe(200);await deliver(purchase.remote.id);
    expect(await paymentRow(purchase.id)).toMatchObject({fulfillment_state:'unfulfilled',refund_state:'partial'});expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
    const row=(await reviews(owner.token)).json().data.entries[0];expect((await resolve(owner.token,row,0)).statusCode).toBe(201);
    expect(await paymentRow(purchase.id)).toMatchObject({fulfillment_state:'granted'});expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(1);
    const other=await actor(),second=await known(other),full=payments.refund(second.remote.id,1000);await deliver(second.remote.id,full.id);await deliver(second.remote.id);
    const fullRow=(await reviews(owner.token)).json().data.entries.find((r:{payment_id:string})=>r.payment_id!==(row as {payment_id:string}).payment_id);
    expect((await resolve(owner.token,fullRow,0)).statusCode).toBe(201);expect((await paymentRow(second.id)).fulfillment_state).toBe('unfulfilled');expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(1);
  });
  it('over-refund and conflicting same-ID evidence roll back facts and event claim; owner stale/body/unsafe decisions refuse',async()=>{
    const buyer=await actor(),owner=await actor('42'),purchase=await known(buyer);await deliver(purchase.remote.id);
    const first=payments.refund(purchase.remote.id,600);await deliver(purchase.remote.id,first.id);const second=payments.refund(purchase.remote.id,500);
    expect((await deliver(purchase.remote.id,second.id)).statusCode).toBe(400);expect((await pool.query('SELECT id FROM payment_refund')).rowCount).toBe(1);
    expect((await pool.query('SELECT provider_event_id FROM payment_event WHERE provider_event_id=$1',[`refund_succeeded:${second.id}`])).rowCount).toBe(0);
    payments.__state.refunds.set(first.id,{...first,amountMinor:500});expect((await deliver(purchase.remote.id,first.id)).statusCode).toBe(400);payments.__state.refunds.set(first.id,first);
    const row=(await reviews(owner.token)).json().data.entries[0];expect((await resolve(owner.token,{...row,refund_version:'0'.repeat(64)},0)).statusCode).toBe(409);
    expect((await resolve(owner.token,row,0,randomUUID(),{evidence_ref:'https://evil.test'})).statusCode).toBe(422);
    expect((await app.inject({url:'/api/v1/admin/refund-reviews',cookies:{n4_session:buyer.token}})).statusCode).toBe(404);
    expect((await resolve(owner.token,row,0,randomUUID(),{entitlement_action:'set_end',new_end:'1900-01-01T00:00:00Z'})).statusCode).toBe(409);
  });
  it('manual expiry and reconciliation never call create, even for an expired active subscription',async()=>{
    const buyer=await actor(),purchase=await known(buyer);let creates=0,gets=0;
    const create=payments.createAdmittedPayment.bind(payments),get=payments.getPayment.bind(payments);
    payments.createAdmittedPayment=async token=>{creates++;return create(token);};payments.getPayment=async id=>{gets++;return get(id);};
    await pool.query('UPDATE payment_intent SET provider_payment_id=$2 WHERE id=$1',[purchase.id,purchase.remote.id]);
    expect(await reconcileKnownPaymentIntents({pool,payments,holdDays:14})).toMatchObject({checked:1,applied:1});expect(creates).toBe(0);expect(gets).toBe(1);
    await pool.query("UPDATE subscription SET current_period_start=clock_timestamp()-interval '31 days',current_period_end=clock_timestamp()-interval '1 day'");
    const status=await app.inject({url:'/api/v1/subscription',cookies:{n4_session:buyer.token}});expect(status.json().data).toMatchObject({paid_access:false,status:'expired',manual_renewal:true});expect(creates).toBe(0);
    expect((await checkout(buyer.token)).statusCode).toBe(200);expect(creates).toBe(1);
  });
  it('same-key frozen request wins over changed current price/period/origin while payment membership stays exact',async()=>{
    const buyer=await actor(),key=randomUUID(),paid=await checkout(buyer.token,key),id=paid.json().data.intent_id;
    const before=(await pool.query('SELECT provider_request_bytes,return_url,period_days,price_minor FROM payment_intent WHERE id=$1',[id])).rows[0];
    const changedConfig=testApiConfig();const changed=buildServer({pool,payments,logger,config:{...changedConfig,appOrigin:'https://changed.test',subscription:{...changedConfig.subscription,priceMinor:200000,periodDays:60}}});applications.push(changed);await changed.ready();
    const response=await changed.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:buyer.token},headers:{origin:'https://changed.test'},payload:{idempotency_key:key,receipt_email:'Buyer@example.test'}});
    expect(response.statusCode,response.body).toBe(200);expect(response.json().data.intent_id).toBe(id);
    expect((await pool.query('SELECT provider_request_bytes,return_url,period_days,price_minor FROM payment_intent WHERE id=$1',[id])).rows[0]).toEqual(before);
  });
  it('pending needs a safe URL for201; no URL is unconfirmed and only verified cancellation is canceled',async()=>{
    const buyer=await actor(),key=randomUUID(),create=payments.createAdmittedPayment.bind(payments);
    payments.createAdmittedPayment=async token=>{const paid=await create(token);const pending={...paid,status:'pending' as const,paid:false,paidAt:null,confirmationUrl:'https://fake-provider.invalid/confirm'};payments.__state.payments.set(paid.id,pending);return pending;};
    const pending=await checkout(buyer.token,key);expect(pending.statusCode,pending.body).toBe(201);expect(pending.json().data).toMatchObject({payment_state:'pending',redirect_url:'https://fake-provider.invalid/confirm',fulfillment_state:'unfulfilled'});
    const intent=pending.json().data.intent_id,remote=await payments.getPaymentByOrder(intent);
    payments.__state.payments.set(remote.id,{...remote,confirmationUrl:null});
    const unknown=await checkout(buyer.token,key);expect(unknown.statusCode).toBe(200);expect(unknown.json().data).toMatchObject({payment_state:'unconfirmed',redirect_url:null});
    payments.__state.payments.set(remote.id,{...remote,status:'canceled',paid:false,paidAt:null,confirmationUrl:null});
    const canceled=await checkout(buyer.token,key);expect(canceled.statusCode).toBe(200);expect(canceled.json().data).toMatchObject({payment_state:'canceled',redirect_url:null});
    expect((await pool.query('SELECT id FROM subscription')).rowCount).toBe(0);
  });
  it('actual payout, registry and earnings subtract the same remaining review hold without rewriting historic totals',async()=>{
    const owner=await actor('42'),buyer=await actor(),partnerActor=await actor(),partner=await affiliate(buyer,partnerActor.accountId),purchase=await known(buyer,1000,1000,true);
    await deliver(purchase.remote.id);const refund=payments.refund(purchase.remote.id,100);await deliver(purchase.remote.id,refund.id);
    const earnings=await app.inject({url:'/api/v1/partner/earnings',cookies:{n4_session:partnerActor.token}});
    expect(earnings.json().data).toMatchObject({balance_minor:485,accrued_total_minor:485,held_for_review_minor:485,payable_minor:0});
    const registry=await app.inject({url:'/api/v1/admin/export/payout-register',cookies:{n4_session:owner.token}});expect(registry.statusCode).toBe(200);expect(registry.body).toContain('Удержано на разбор');expect(registry.body).toContain('4,85');
    const payout=await app.inject({method:'POST',url:'/api/v1/admin/payouts',headers:{origin},cookies:{n4_session:owner.token},payload:{partner_id:partner,amount_minor:1,payout_key:'held-payout'}});
    expect(payout.statusCode).toBe(422);expect((await pool.query("SELECT id FROM commission_entry WHERE kind='payout'")).rowCount).toBe(0);
    const row=(await reviews(owner.token)).json().data.entries[0];await resolve(owner.token,row,100);
    const good=await app.inject({method:'POST',url:'/api/v1/admin/payouts',headers:{origin},cookies:{n4_session:owner.token},payload:{partner_id:partner,amount_minor:385,payout_key:'resolved-payout'}});
    expect(good.statusCode,good.body).toBe(201);expect(good.json().data.available_after_minor).toBe(0);
  });
  it('owner set_end uses the exact current microseconds and refuses an aggregate funded by another payment',async()=>{
    const owner=await actor('42'),buyer=await actor(),purchase=await known(buyer);await deliver(purchase.remote.id);
    await pool.query("UPDATE subscription SET current_period_start=clock_timestamp()-interval '31 days',current_period_end=clock_timestamp()-interval '1 day'");
    expect((await checkout(buyer.token)).statusCode).toBe(200);
    const refund=payments.refund(purchase.remote.id,100);await deliver(purchase.remote.id,refund.id);
    const row=(await reviews(owner.token)).json().data.entries[0];expect(row.expected_end).toMatch(/\.\d{6}Z$/);
    const result=await resolve(owner.token,row,0,randomUUID(),{entitlement_action:'set_end',new_end:new Date(Date.now()+86400000).toISOString()});expect(result.statusCode).toBe(409);
    const stale=await resolve(owner.token,row,0,randomUUID(),{expected_end:'2000-01-01T00:00:00.000000Z'});expect(stale.statusCode).toBe(409);
  });
});

async function waitMoneyLock() {
  for(let n=0;n<200;n++) {
    if((await pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name='n4-p3-writers' AND wait_event_type='Lock'")).rowCount)return;
    await new Promise(r=>setTimeout(r,5));
  }
  throw new Error('actual_monetary_wait_missing');
}
async function gatedMoneyRace(sql:string,id:string,first:()=>Promise<unknown>,second:()=>Promise<unknown>) {
  const blocker=await pool.connect();let a:Promise<unknown>|undefined,b:Promise<unknown>|undefined;
  try {
    await blocker.query('BEGIN');await blocker.query(sql,[id]);
    a=first();await waitMoneyLock();b=second();
    // The second participant must be in flight before release; the first has
    // already reached its real PostgreSQL barrier, so ordering is not a timer guess.
    await new Promise(r=>setTimeout(r,10));await blocker.query('COMMIT');
    return await Promise.all([a,b]);
  } finally {await blocker.query('ROLLBACK');blocker.release();await Promise.allSettled([a,b]);}
}
describe('P3 exact operator and HTTP boundaries',()=>{
  it('single-funded set_end succeeds once and changed same-key decision conflicts',async()=>{
    const owner=await actor('42'),buyer=await actor();await affiliate(buyer);const purchase=await known(buyer);await deliver(purchase.remote.id);
    const refund=payments.refund(purchase.remote.id,100);await deliver(purchase.remote.id,refund.id);
    const row=(await reviews(owner.token)).json().data.entries[0],newEnd=new Date(Date.now()+86400000).toISOString();
    const extra={entitlement_action:'set_end',new_end:newEnd};
    const result=await resolve(owner.token,row,100,'single-funded',extra);expect(result.statusCode,result.body).toBe(201);
    expect((await resolve(owner.token,row,100,'single-funded',extra)).statusCode).toBe(200);
    expect((await resolve(owner.token,row,101,'single-funded',extra)).statusCode).toBe(409);
    expect((await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end.toISOString()).toBe(newEnd);
    expect((await pool.query('SELECT id FROM refund_resolution')).rowCount).toBe(1);
    expect((await pool.query("SELECT amount_minor FROM commission_entry WHERE kind='clawback'")).rows).toEqual([{amount_minor:-100}]);
  });
  it('4096-byte body and IP rate limits precede parsing and preserve private early failures',async()=>{
    const buyer=await actor();const oversized=await app.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:buyer.token},headers:{origin},payload:{idempotency_key:'x'.repeat(5000),receipt_email:'a@b.test'}});
    expect(oversized.statusCode).toBe(413);expect(oversized.headers['cache-control']).toContain('no-store');
    expect((await pool.query('SELECT id FROM payment_intent')).rowCount).toBe(0);
    const limited=buildServer({pool,payments,logger,config:testApiConfig({rateLimits:{mutatePerMinute:1,readPerMinute:1000}})});applications.push(limited);await limited.ready();
    expect((await checkout(buyer.token,randomUUID(),'Buyer@example.test',limited)).statusCode).toBe(200);
    const refused=await limited.inject({method:'POST',url:'/api/v1/subscription/checkout',cookies:{n4_session:buyer.token},headers:{origin,'content-type':'application/json'},payload:'{broken-json'});
    expect(refused.statusCode,refused.body).toBe(429);expect(refused.headers['retry-after']).toBeDefined();expect(refused.headers['cache-control']).toContain('no-store');
    expect((await pool.query('SELECT id FROM payment_intent')).rowCount).toBe(1);
  });
});
describe('P3 actual monetary serialization barriers',()=>{
  for(const first of ['refund','payout']as const)it(`${first} before the other: partner lock linearizes the payout hold`,async()=>{
    const owner=await actor('42'),buyer=await actor(),partner=await affiliate(buyer),purchase=await known(buyer,1000,1000,true);
    await deliver(purchase.remote.id);const refund=payments.refund(purchase.remote.id,100);
    const refundCall=()=>deliver(purchase.remote.id,refund.id);
    const payoutCall=()=>app.inject({method:'POST',url:'/api/v1/admin/payouts',headers:{origin},cookies:{n4_session:owner.token},payload:{partner_id:partner,amount_minor:485,payout_key:`barrier-${first}`}});
    const result=await gatedMoneyRace('SELECT id FROM partner WHERE id=$1 FOR UPDATE',partner,first==='refund'?refundCall:payoutCall,first==='refund'?payoutCall:refundCall);
    const payout=result[first==='payout'?0:1] as Awaited<ReturnType<typeof payoutCall>>;
    expect(payout.statusCode,payout.body).toBe(first==='refund'?422:201);
    expect((await paymentRow(purchase.id)).refund_state).toBe('partial');
    expect((await pool.query("SELECT count(*)::int AS n FROM commission_entry WHERE kind='payout'")).rows[0]!.n).toBe(first==='payout'?1:0);
    const balance=await withTransaction(pool,db=>readPartnerReviewBalance(db,partner,new Date()));
    expect(balance.payableMinor).toBe(first==='payout'?-485:0);expect(balance.heldForReviewMinor).toBe(485);
  });
  for(const first of ['review','refund']as const)it(`${first} before the other: current refund digest decides resolution, newer hold survives`,async()=>{
    const owner=await actor('42'),buyer=await actor();await affiliate(buyer);const purchase=await known(buyer,1000,1000,true);await deliver(purchase.remote.id);
    const refund=payments.refund(purchase.remote.id,100);await deliver(purchase.remote.id,refund.id);
    const row=(await reviews(owner.token)).json().data.entries[0],next=payments.refund(purchase.remote.id,100);
    const reviewCall=()=>resolve(owner.token,row,100,'barrier-review'),refundCall=()=>deliver(purchase.remote.id,next.id);
    const result=await gatedMoneyRace('SELECT id FROM payment WHERE id=$1 FOR UPDATE',row.payment_id,first==='review'?reviewCall:refundCall,first==='review'?refundCall:reviewCall);
    const review=result[first==='review'?0:1] as Awaited<ReturnType<typeof reviewCall>>;
    expect(review.statusCode,review.body).toBe(first==='review'?201:409);
    expect((await paymentRow(purchase.id)).needs_review).toBe(true);
    expect((await pool.query('SELECT id FROM refund_resolution')).rowCount).toBe(first==='review'?1:0);
    const latest=(await reviews(owner.token)).json().data.entries[0];expect(latest.refund_version).not.toBe(row.refund_version);
    if(first==='review')expect((await resolve(owner.token,row,100,'barrier-review')).statusCode).toBe(200);
    expect((await paymentRow(purchase.id)).needs_review).toBe(true);
  });
  for(const first of ['review','erase']as const)it(`${first} before the other: erased customer is never restored by a review`,async()=>{
    const owner=await actor('42'),buyer=await actor();await affiliate(buyer);const purchase=await known(buyer);await deliver(purchase.remote.id);
    const refund=payments.refund(purchase.remote.id,100);await deliver(purchase.remote.id,refund.id);
    const row=(await reviews(owner.token)).json().data.entries[0];
    const reviewCall=()=>resolve(owner.token,row,100,'erase-review'),eraseCall=()=>app.inject({method:'DELETE',url:'/api/v1/account',cookies:{n4_session:buyer.token},payload:{confirm:true,scope:'erase_all'}});
    const result=await gatedMoneyRace('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',buyer.accountId,first==='review'?reviewCall:eraseCall,first==='review'?eraseCall:reviewCall);
    const review=result[first==='review'?0:1] as Awaited<ReturnType<typeof reviewCall>>;
    expect(review.statusCode,review.body).toBe(first==='review'?201:409);
    expect((await pool.query('SELECT status FROM account WHERE id=$1',[buyer.accountId])).rows[0]!.status).toBe('erasing');
    expect((await pool.query('SELECT snapshot_scrubbed_at,provider_request_bytes FROM payment_intent WHERE id=$1',[purchase.id])).rows[0]).toMatchObject({provider_request_bytes:null});
    expect((await pool.query('SELECT id FROM refund_resolution')).rowCount).toBe(first==='review'?1:0);
  });
});
