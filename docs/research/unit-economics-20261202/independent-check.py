#!/usr/bin/env python3
"""Independent arithmetic audit; standard library only, no calculator import/network.

Recomputes the published cohort model at Decimal precision 60; exact rational
rounding prevents repeating-decimal errors in integer Free population counts.
Run without Python -O, because failed audit assertions must stop execution.
"""
import json,csv,hashlib,copy
from decimal import Decimal as X, getcontext, ROUND_CEILING, ROUND_HALF_UP, ROUND_FLOOR
from fractions import Fraction
from pathlib import Path
getcontext().prec=60
p=Path(__file__).resolve().parent
c=json.loads((p/'inputs.json').read_text(),parse_float=X)
j=json.loads((p/'final-calculations.json').read_text(),parse_float=X)
d=lambda n:X(str(n)); z=d(0); one=d(1)
tol=d('0.000000006')
def same(got,want,label):
 assert abs(d(got)-want)<=tol,(label,got,str(want))
def up(n):return int(n.to_integral_value(rounding=ROUND_CEILING))
def cents(n):return n.quantize(d('.01'),rounding=ROUND_HALF_UP)
def exact_free(paid,q):
 r=Fraction(str(q)); a=paid*(1-r)/r
 return -(-a.numerator//a.denominator)
def mf(t):
 m=c['money']; price=d(m['price_rub']); fee=cents(price*d(m['processor_fee_rate']))
 blogger=((price if m.get('commission_basis')=='gross' else price-fee)*d(m['blogger_share_of_processor_net'])).quantize(d('.01'),rounding=ROUND_FLOOR)*d(m['blogger_paid_share'])
 receipt=cents(max(price*d(m['receipt_rate']),d(m['receipt_min_rub']))*(1+d(m['receipt_vat_rate'])))
 return price-fee-blogger-receipt-cents(price*d(t))
def fixed(vm):
 i=c['infra']; v=i['vm_profiles'][vm]
 return d(i['hours'])*(d(v['compute_rub_per_hour'])+d(v['disk_gib'])*d(i['ssd_rub_per_gib_hour'])+d(i['ipv4_rub_per_hour'])+d(v['disk_gib'])*d(i['backup_rub_per_gib_hour'])*d(i['backup_full_disk_equivalents']))+d(c['money']['other_fixed_rub'])
def cost(profile,fx=None,promo=False):
 m=c['models']; s=c['s3']; t=m['profiles'][profile]
 ti=d(t['input_tokens']); to=d(t['output_tokens_including_reasoning']); e=d(t['escalation_fraction']); attempts=1+d(m['extra_billable_attempts_rate']); markup=1+d(m['requesty_markup'])
 pref='escalation_promo' if promo else 'escalation'
 # Independent direct weighted price of primary and additional escalation attempts.
 modelusd=(ti*(d(m['primary_input_usd_per_million'])+e*d(m[pref+'_input_usd_per_million']))+to*(d(m['primary_output_usd_per_million'])+e*d(m[pref+'_output_usd_per_million'])))/d(1000000)*attempts*markup
 fx=d(c['fx']['spot_rub_per_usd'] if fx is None else fx)*(1+d(c['fx']['funding_spread_rate']))
 original=d(s['original_mib']); normalized=d(s['normalized_mib']); card=d(s['card_mib']); cards=d(s['cards_per_scan']); views=d(s['card_views_per_card']); owner=d(s['owner_photo_views_per_scan'])
 photo=attempts*(original+normalized)/1024*d(s['photo_retention_days'])/d(c['period_days']); cardstock=cards*card/1024*d(s['analysis_month'])
 storage=(photo+cardstock)*d(s['storage_rub_per_gib_month'])
 getn=attempts*(2+d(s['get_versioning_checks_per_scan'])+e)+cards*(1+views)+owner; putn=2*attempts+cards
 ops=(getn*d(s['get_rub_per_1000'])+putn*d(s['put_rub_per_1000']))/1000
 s3traffic=(attempts*original+attempts*normalized*(1+e)+cards*original+cards*views*card+owner*normalized)/1024*d(s['egress_rub_per_gib'])
 vmtraffic=(attempts*normalized*d(s['base64_expansion'])*(1+e)+cards*views*card+owner*normalized)/1024*d(s['vm_egress_rub_per_gib'])
 return modelusd*fx+storage+ops+s3traffic+vmtraffic,attempts,e
for k,v in j['money_flows'].items():same(v['available_before_usage'],mf(k),'moneyflow '+k)
for vm,v in j['fixed_costs'].items():same(v['total'],fixed(vm),'fixed '+vm)
for k,v in j['scan_costs'].items():same(v['total_rub'],cost(k)[0],'scan '+k)
counts={'no_break_even':0,'within_aggregate_quota_envelope':0,'requires_quota_change':0}
baseline=copy.deepcopy(c)
alts={'commission_gross':('money','commission_basis','gross'),'receipt_vat22':('money','receipt_vat_rate',d('.22')),'funding_spread5pct':('fx','funding_spread_rate',d('.05')),'price1500':('money','price_rub',1500),'price2000':('money','price_rub',2000),'extra_operations25000':('money','other_fixed_rub',25000),'free_usage30':('workload','free_scans_per_month',30),'free_usage10':('workload','free_scans_per_month',10)}
for i,r in enumerate(j['scenarios']+j['fx_and_promotion_sensitivity']+j['business_sensitivities']):
 c=copy.deepcopy(baseline)
 if 'alternative' in r:
  section,key,value=alts[r['alternative']]
  target=c['workloads']['planning'] if section=='workload' else c[section]
  target[key]=value
 C,attempts,e=cost(r['profile'],r.get('fx'),r.get('promo',False)); w=c['workloads'][r['workload']]; q=d(r['conversion']); paidusage=d(w['paid_scans_per_month']); freeusage=d(w['free_scans_per_month']); M=mf(r['tax_rate'])-paidusage*C; FC=freeusage*C; F=fixed(r['vm']); E=M-(1-q)/q*FC
 minimum=FC/(M+FC) if M+FC>0 else None
 if minimum is None:assert r['minimum_conversion_infimum'] is None
 else:same(r['minimum_conversion_infimum'],minimum,f'{i} min_conversion')
 for k,v in {'scan_cost_rub':C,'paid_usage_cost_rub':paidusage*C,'free_user_cost_rub':FC,'paid_margin_rub':M,'effective_margin_per_paid_rub':E,'fixed_rub':F}.items():same(r[k],v,f'{i} '+k)
 if E<=0:
  assert r['status']=='no_break_even' and all(r[k] is None for k in ['paid','free','total_mau'])
  counts['no_break_even']+=1; continue
 paid=max(1,up(F/E))
 while paid*M-d(exact_free(paid,q))*FC-F<0:paid+=1
 free=exact_free(paid,q); balance=paid*M-free*FC-F; scans=paid*paidusage+free*freeusage; quota=scans*attempts*(1+e); escalations=scans*attempts*e
 assert (r['paid'],r['free'],r['total_mau'])==(paid,free,paid+free),(i,'populations',r,paid,free)
 same(r['balance_rub'],balance,f'{i} balance'); same(r['balance_one_fewer_paid_rub'],(paid-1)*M-exact_free(paid-1,q)*FC-F,f'{i} previous')
 assert balance>=0 and (paid-1)*M-exact_free(paid-1,q)*FC-F<0,(i,'minimality')
 same(r['monthly_scans'],scans,f'{i} scans'); same(r['monthly_quota_units'],quota,f'{i} quota');same(r['monthly_escalation_calls'],escalations,f'{i} escalations')
 reasons=[]; l=c['quotas']; days=d(c['period_days'])
 if quota>d(l['primary_plus_escalation_calls_per_day'])*days:reasons.append('global_calls_quota')
 if escalations>d(l['escalation_calls_per_day'])*days:reasons.append('escalation_calls_quota')
 if paidusage*attempts*(1+e)>d(l['pro_primary_calls_per_day'])*days:reasons.append('pro_user_quota')
 if free>0 and freeusage*attempts*(1+e)>d(l['free_calls_per_day'])*days:reasons.append('free_user_quota')
 assert r['quota_reasons']==reasons
 expected='requires_quota_change' if reasons else 'within_aggregate_quota_envelope';assert r['status']==expected
 counts[expected]+=1
rows=list(csv.DictReader((p/'scenarios.csv').open()))
assert len(rows)==len(j['scenarios'])
for i,(got,want) in enumerate(zip(rows,j['scenarios'])):
 for key,value in got.items():
  if value=='':assert want.get(key) is None,(i,key,value,want)
  elif isinstance(want.get(key),(int,X,float)):same(value,d(want[key]),f'CSV {i} {key}')
  else:assert value==want[key],(i,key)
print('Independent Decimal60 + exact Fraction cohort rounding: PASS')
print('Scenarios',len(j['scenarios']),'FX/promotion sensitivity',len(j['fx_and_promotion_sensitivity']),'Business',len(j['business_sensitivities']),'CSV',len(rows))
print('Counts',counts)
for name in ['inputs.json','calculate.py','final-calculations.json','scenarios.csv']:
 print(name,hashlib.sha256((p/name).read_bytes()).hexdigest())
