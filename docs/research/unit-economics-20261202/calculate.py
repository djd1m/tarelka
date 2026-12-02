#!/usr/bin/env python3
"""Reproducible 30-day planning model. Python 3 standard library only; no network."""
from __future__ import annotations

import argparse
import csv
import json
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, getcontext
from pathlib import Path

getcontext().prec = 32
ROOT = Path(__file__).resolve().parent
D = lambda value: Decimal(str(value))
ZERO = D(0)
ONE = D(1)


def ceiling(value):
    return int(value.to_integral_value(rounding=ROUND_CEILING))


def cents(value):
    return value.quantize(D('0.01'), rounding=ROUND_HALF_UP)


def public(value):
    if isinstance(value, Decimal):
        return float(value.quantize(D('0.00000001')))
    if isinstance(value, dict):
        return {key: public(item) for key, item in value.items()}
    if isinstance(value, list):
        return [public(item) for item in value]
    return value


def money_flow(config, tax=None):
    m = config['money']
    price = D(m['price_rub'])
    processor = cents(price * D(m['processor_fee_rate']))
    blogger_base = price if m.get('commission_basis') == 'gross' else price - processor
    blogger = (blogger_base * D(m['blogger_share_of_processor_net'])).quantize(D('0.01'), rounding=ROUND_FLOOR) * D(m['blogger_paid_share'])
    receipt = cents(max(price * D(m['receipt_rate']), D(m['receipt_min_rub'])) * (ONE + D(m['receipt_vat_rate'])))
    income_tax = cents(price * D(m['income_tax_rate'] if tax is None else tax))
    return dict(price=price, processor=processor, blogger=blogger, receipt=receipt, income_tax=income_tax,
                available_before_usage=price - processor - blogger - receipt - income_tax)


def fixed_cost(config, vm):
    i = config['infra']
    v = i['vm_profiles'][vm]
    components = dict(compute=D(v['compute_rub_per_hour']) * D(i['hours']),
                      disk=D(v['disk_gib']) * D(i['ssd_rub_per_gib_hour']) * D(i['hours']),
                      ipv4=D(i['ipv4_rub_per_hour']) * D(i['hours']),
                      backup=D(v['disk_gib']) * D(i['backup_rub_per_gib_hour']) * D(i['hours']) * D(i['backup_full_disk_equivalents']),
                      other=D(config['money']['other_fixed_rub']))
    return dict(components=components, total=sum(components.values(), ZERO))


def scan_cost(config, profile, fx=None, promo=False, month=None):
    m, s = config['models'], config['s3']
    t = m['profiles'][profile]
    input_tokens, output_tokens = D(t['input_tokens']), D(t['output_tokens_including_reasoning'])
    escalation = D(t['escalation_fraction'])
    attempts = ONE + D(m['extra_billable_attempts_rate'])
    rate = D(config['fx']['spot_rub_per_usd'] if fx is None else fx) * (ONE + D(config['fx']['funding_spread_rate']))
    prefix = 'escalation_promo' if promo else 'escalation'
    primary_usd = (input_tokens * D(m['primary_input_usd_per_million']) + output_tokens * D(m['primary_output_usd_per_million'])) / D(1000000)
    escalation_usd = (input_tokens * D(m[prefix + '_input_usd_per_million']) + output_tokens * D(m[prefix + '_output_usd_per_million'])) / D(1000000)
    model_usd = (primary_usd + escalation * escalation_usd) * (ONE + D(m['requesty_markup'])) * attempts
    month = D(s['analysis_month'] if month is None else month)
    cards, views = D(s['cards_per_scan']), D(s['card_views_per_card'])
    original, normalized, card = D(s['original_mib']), D(s['normalized_mib']), D(s['card_mib'])
    # Conservative ending stock, including full retry uploads; cards persist across cohorts.
    photo_stock_gib = attempts * (original + normalized) / D(1024) * D(s['photo_retention_days']) / D(config['period_days'])
    card_stock_gib = cards * card / D(1024) * month
    storage = (photo_stock_gib + card_stock_gib) * D(s['storage_rub_per_gib_month'])
    gets = attempts * (D(2) + escalation + D(s['get_versioning_checks_per_scan'])) + cards * (ONE + views) + D(s['owner_photo_views_per_scan'])
    puts = D(2) * attempts + cards
    operations = gets / D(1000) * D(s['get_rub_per_1000']) + puts / D(1000) * D(s['put_rub_per_1000'])
    # Bill every GET image payload; no unverified intra-cloud/free-egress allowance credited.
    s3_get_gib = (attempts * (original + normalized * (ONE + escalation)) + cards * (original + views * card) + D(s['owner_photo_views_per_scan']) * normalized) / D(1024)
    s3_egress = s3_get_gib * D(s['egress_rub_per_gib'])
    # VM -> Requesty: base64 upload; VM -> browser: proxied card JPEG.
    vm_out_gib = (attempts * normalized * D(s['base64_expansion']) * (ONE + escalation) + cards * views * card + D(s['owner_photo_views_per_scan']) * normalized) / D(1024)
    vm_egress = vm_out_gib * D(s['vm_egress_rub_per_gib'])
    return dict(model_usd=model_usd, model_rub=model_usd * rate, photo_stock_gib=photo_stock_gib,
                permanent_card_stock_gib=card_stock_gib, storage_rub=storage, operations_rub=operations,
                s3_egress_rub=s3_egress, vm_egress_rub=vm_egress,
                total_rub=model_usd * rate + storage + operations + s3_egress + vm_egress,
                primary_calls_per_scan=attempts, escalation_calls_per_scan=attempts * escalation,
                quota_units_per_scan=attempts * (ONE + escalation))


def profit_at(paid, free, paid_margin, free_cost, fixed):
    return D(paid) * paid_margin - D(free) * free_cost - fixed


def break_even(config, profile, workload, conversion, vm='pilot', tax=None, fx=None, promo=False):
    q = D(conversion)
    if not ZERO < q <= ONE:
        raise ValueError('conversion must be in (0, 1]')
    c = scan_cost(config, profile, fx=fx, promo=promo)
    w = config['workloads'][workload]
    paid_usage, free_usage = D(w['paid_scans_per_month']), D(w['free_scans_per_month'])
    available = money_flow(config, tax)['available_before_usage']
    paid_margin = available - paid_usage * c['total_rub']
    free_cost = free_usage * c['total_rub']
    free_per_paid = (ONE - q) / q
    effective_margin = paid_margin - free_per_paid * free_cost
    fixed = fixed_cost(config, vm)['total']
    # Infimum in the continuous population model; equality never covers positive fixed costs.
    min_conversion = free_cost / (paid_margin + free_cost) if paid_margin + free_cost > ZERO else None
    row = dict(profile=profile, workload=workload, conversion=q, vm=vm,
               tax_rate=D(config['money']['income_tax_rate'] if tax is None else tax),
               scan_cost_rub=c['total_rub'], paid_usage_cost_rub=paid_usage*c['total_rub'], free_user_cost_rub=free_cost,
               paid_margin_rub=paid_margin, effective_margin_per_paid_rub=effective_margin,
               fixed_rub=fixed, minimum_conversion_infimum=min_conversion)
    if effective_margin <= ZERO:
        return dict(row, status='no_break_even', paid=None, free=None, total_mau=None,
                    reason='Non-positive contribution after free population cost; more users cannot cover fixed costs.')
    paid = max(1, ceiling(fixed / effective_margin))
    free = ceiling(D(paid) * free_per_paid)
    while profit_at(paid, free, paid_margin, free_cost, fixed) < ZERO:
        paid += 1
        free = ceiling(D(paid) * free_per_paid)
    scans = D(paid) * paid_usage + D(free) * free_usage
    quota = scans * c['quota_units_per_scan']
    escalation = scans * c['escalation_calls_per_scan']
    days = D(config['period_days'])
    limits = config['quotas']
    reasons = []
    if quota > D(limits['primary_plus_escalation_calls_per_day']) * days:
        reasons.append('global_calls_quota')
    if escalation > D(limits['escalation_calls_per_day']) * days:
        reasons.append('escalation_calls_quota')
    if paid_usage * c['quota_units_per_scan'] > D(limits['pro_primary_calls_per_day']) * days:
        reasons.append('pro_user_quota')
    if free > 0 and free_usage * c['quota_units_per_scan'] > D(limits['free_calls_per_day']) * days:
        reasons.append('free_user_quota')
    return dict(row, status='requires_quota_change' if reasons else 'within_aggregate_quota_envelope',
                paid=paid, free=free, total_mau=paid+free, monthly_scans=scans, monthly_quota_units=quota,
                monthly_escalation_calls=escalation, quota_reasons=reasons,
                balance_rub=profit_at(paid, free, paid_margin, free_cost, fixed),
                balance_one_fewer_paid_rub=profit_at(paid-1, ceiling(D(paid-1)*free_per_paid), paid_margin, free_cost, fixed),
                note='Aggregate monthly quota fit is necessary, not sufficient: daily peaks/shared IP/Pro escalation10 and VM throughput remain unproven.')


def generate(config):
    rows = [break_even(config, profile, workload, q, vm, tax)
            for profile in config['models']['profiles']
            for workload in config['workloads']
            for q in config['conversion_rates']
            for vm in config['infra']['vm_profiles']
            for tax in [0, 0.06]]
    sensitivity = [dict(fx=fx, promo=promo, **break_even(config, 'planning', 'planning', q, fx=fx, promo=promo))
                   for fx in config['fx']['stress_rub_per_usd'] for promo in [False, True] for q in [0.1, 0.2, 0.3]]
    business = []
    alternatives = [('commission_gross', 'money', 'commission_basis', 'gross'),
                    ('receipt_vat22', 'money', 'receipt_vat_rate', .22),
                    ('funding_spread5pct', 'fx', 'funding_spread_rate', .05),
                    ('price1500', 'money', 'price_rub', 1500),
                    ('price2000', 'money', 'price_rub', 2000),
                    ('extra_operations25000', 'money', 'other_fixed_rub', 25000),
                    ('free_usage30', 'workload', 'free_scans_per_month', 30),
                    ('free_usage10', 'workload', 'free_scans_per_month', 10)]
    for name, section, key, value in alternatives:
        changed = json.loads(json.dumps(config))
        target = changed['workloads']['planning'] if section == 'workload' else changed[section]
        target[key] = value
        for q in [.05, .1, .2, .3]:
            business.append(dict(alternative=name, **break_even(changed,'planning','planning',q)))
    return public(dict(as_of=config['as_of'], money_flows={str(t): money_flow(config,t) for t in [0,.06]},
                       fixed_costs={vm: fixed_cost(config,vm) for vm in config['infra']['vm_profiles']},
                       scan_costs={name: scan_cost(config,name) for name in config['models']['profiles']},
                       scenarios=rows, fx_and_promotion_sensitivity=sensitivity, business_sensitivities=business))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inputs', type=Path, default=ROOT/'inputs.json')
    parser.add_argument('--output-dir', type=Path, default=ROOT)
    args = parser.parse_args()
    config = json.loads(args.inputs.read_text())
    result = generate(config)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir/'final-calculations.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    keys = ['profile','workload','conversion','vm','tax_rate','scan_cost_rub','effective_margin_per_paid_rub','paid','free','total_mau','fixed_rub','balance_rub','monthly_scans','monthly_quota_units','status']
    with (args.output_dir/'scenarios.csv').open('w',newline='') as stream:
        writer=csv.DictWriter(stream,fieldnames=keys,extrasaction='ignore',lineterminator='\n');writer.writeheader();writer.writerows(result['scenarios'])
    print(json.dumps({key:result[key] for key in ['money_flows','fixed_costs','scan_costs']},ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
