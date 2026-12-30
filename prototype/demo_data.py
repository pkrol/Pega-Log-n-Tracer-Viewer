"""Synthetic demo traces for tracer-lens-demo.html (fictional app "Acme Claims").

No real lab or client data: every class, ruleset, operator and value here is made up.
The rows have the same shape as live mode (browser/remote-tracer.js fetchBatch + page values).
"""
import copy
import random

R = random.Random(7)
DP_KEY = 'RULE-DECLARE-PAGES %s #20260105T101500.000 GMT'


class Gen:
    def __init__(self):
        self.rows = []

    def add(self, type_, rule, rs, page='', **kw):
        r = {'seq': len(self.rows), 'type': type_, 'rule': rule, 'rs': rs, 'step': '', 'method': '', 'status': '',
             'info': '', 'ms': '', 'page': page, 'thread': 'STANDARD'}
        r.update(kw)
        self.rows.append(r)
        return r

    def act(self, rule, rs, page, steps, self_ms=0, **end):
        """steps: list of (method, body or None, status). body() runs nested calls and returns their ms."""
        self.add('Activity Begin', rule, rs, page)
        total = self_ms
        for i, (method, body, status) in enumerate(steps, 1):
            self.add('Step Begin', rule, rs, page, step=str(i), method=method)
            ms = (body() if body else 0) + R.randint(0, 1)
            info = 'This step was skipped.' if status in ('Exit Activity', 'Exit Iteration') else ''
            self.add('Step End', rule, rs, page, step=str(i), method=method, status=status or 'GOOD', info=info, ms=str(ms))
            total += ms
        self.add('Activity End', rule, rs, page, ms=str(total), **end)
        return total

    def when(self, rule, rs, page, expr):
        self.add('When Begin', rule, rs, page, method=expr)
        self.add('When End', rule, rs, page, method=expr, ms='0')
        return 0

    def dt(self, rule, rs, page, actions, **end):
        """actions: list of (method, ms or callable returning ms, extra fields for Action End)."""
        self.add('Data Transform Begin', rule, rs, page)
        total = 0
        for i, (method, ms, extra) in enumerate(actions, 1):
            self.add('Action Begin', rule, rs, page, step=str(i), method=method)
            ms = ms() if callable(ms) else ms
            self.add('Action End', rule, rs, page, step=str(i), method=method, ms=str(ms), **(extra or {}))
            total += ms
        self.add('Data Transform End', rule, rs, page, ms=str(total), **end)
        return total

    def dp_load(self, name, rs, scope, body, key_params=None, **vals):
        kp = ' [' + ','.join('%s:"%s"' % kv for kv in key_params.items()) + ']' if key_params else ''
        key, page = DP_KEY % name.upper() + kp, name + kp
        self.add('Data Pages', key, rs, '', method='Data Page Load Begin', status='GOOD', **vals)
        self.add('Data Pages', key, rs, page, method='loading in %s scope' % scope, status='GOOD', **vals)
        ms = body()
        self.add('Data Pages', key, rs, page, method='Data Page Load End', status='GOOD', **vals)
        return ms

    def dp_hit(self, name, rs, fresh=True):
        key = DP_KEY % name.upper()
        self.add('Data Pages', key, rs, name, method='Data page instance found', status='GOOD')
        if fresh:
            self.add('Data Pages', key, rs, name, method='within timeout by %ds' % R.randint(30, 9000), status='fresh')
            self.add('Data Pages', key, rs, name, method='Data page instance is fresh', status='GOOD')
        return 0


def platform_prefs(g):
    """Typical Dev Studio noise: preference lookups with skipped steps."""
    g.dp_hit('D_pzCachedPreference', 'Pega-Gadgets')
    return g.act('Data-Preference-Operator pzGetPreference', 'Pega-Gadgets', 'D_pzCachedPreference', [
        ('Property-Set', lambda: g.when('Data-Preference-Operator pzGetPreference', 'Pega-Gadgets', 'D_pzCachedPreference', 'Param.PreferenceName==""'), ''),
        ('Java', None, ''),
        ('Activity-Clear-Status', None, 'Exit Activity'),
    ])


def platform_section(g, name):
    return g.act('@baseclass ' + name, 'Pega-UIEngine', 'pyWorkPage', [
        ('Property-Set', lambda: g.when('@baseclass ' + name, 'Pega-UIEngine', 'pyWorkPage', 'pyIsReadOnly'), ''),
        ('Call pzGetPreference', lambda: platform_prefs(g), ''),
        ('Java', lambda: R.randint(1, 6), ''),
    ])


def customer_rest(g):
    rs, int_rs = 'AcmeInt_Branch_CustomerAPI', 'Pega-IntegrationEngine'
    page = 'D_AcmeCustomer [CustomerID:"C-1001"]'
    ms = g.dt('ACME-Int-Customer CustomerRequest', rs, page, [
        ('Set .request.customerId', 0, None), ('Set .request.correlationId', 1, None)])
    ms += g.act('Rule-Connect-REST pyInvokeRESTConnector', int_rs, 'ConnectorPage', [
        ('Property-Set', None, ''),
        ('Connect-REST', lambda: 180 + R.randint(0, 25), ''),
        ('Activity-Clear-Status', None, 'Exit Activity'),
    ])
    ms += g.dt('ACME-Int-Customer CustomerResponse', rs, page, [
        ('Set .Name', 0, None), ('Set .Segment', 0, None), ('Append to .Addresses', 2, None),
        ('Set .LastCheckedAt', 1, None)])
    return ms


def scenario_open_case():
    g = Gen()
    app, branch = 'AcmeClaims', 'AcmeClaims_Branch_Validation'

    def open_claim():
        return g.act('ACME-Claims-Work OpenClaim', app, 'pyWorkPage', [
            ('Property-Set', lambda: g.when('ACME-Claims-Work OpenClaim', app, 'pyWorkPage', '.pyStatusWork=="New"'), ''),
            ('Apply-DataTransform', lambda: g.dt('ACME-Claims-Work SetDefaults', app, 'pyWorkPage', [
                ('Set .Priority', 0, None), ('Set .Channel', 0, None), ('Set .DueDate', 1, None)]), ''),
            ('Property-Set', lambda: g.dp_load('D_AcmeCustomer', 'AcmeInt_Branch_CustomerAPI', 'requestor', lambda: customer_rest(g),
                                               key_params={'CustomerID': 'C-1001'}), ''),
            ('Call ValidateClaim', lambda: g.act('ACME-Claims-Work ValidateClaim', branch, 'pyWorkPage', [
                ('Property-Set', lambda: g.when('ACME-Claims-Work ValidateClaim', branch, 'pyWorkPage', '.Amount > 10000'), ''),
                ('Page-Set-Messages', None, 'Exit Iteration'),
                ('Apply-DataTransform', lambda: g.dt('ACME-Claims-Work ScoreRisk', branch, 'pyWorkPage', [
                    ('Set .RiskScore', 3, None), ('When .RiskScore > 70', 0, None), ('Set .NeedsReview', 0, None)]), ''),
            ]), ''),
            ('Obj-Save', lambda: R.randint(4, 9), ''),
        ])

    def wrapper():
        steps = [('Call pzGetPreference', lambda: platform_prefs(g), '') for _ in range(6)]
        steps.append(('Call OpenClaim', open_claim, ''))
        steps += [('Call ' + s, (lambda s=s: platform_section(g, s)), '') for s in
                  ('pzRenderHarness', 'pzHeaderSection', 'pyCaseActionArea', 'pzCaseSummary', 'pzAuditHistory',
                   'pyCaseHeader', 'pzRelatedCases', 'pzAttachments')]
        return g.act('@baseclass pzRunActionWrapper', 'Pega-UIEngine', 'pyWorkPage', steps)

    for _ in range(4):
        g.dp_hit('Declare_AuthPolicies', 'Pega-RulesEngine')
    g.act('Pega-RunRecord pzRunRecordExecute', 'Pega-Desktop', 'RunRecordPrimaryPage', [
        ('Property-Set', None, ''),
        ('Call pzRunActionWrapper', wrapper, ''),
        ('Call ReloadSection', lambda: sum(platform_section(g, s) for s in ('pzStudioFooter', 'pzRecentsList', 'pzExplorer')), ''),
    ])
    return g.rows


def scenario_dp_values():
    """One Data Page load with parameter and primary page values (as captured with "+ page values")."""
    g = Gen()
    rs, cls = 'AcmeInt_Branch_PolicyAPI', 'ACME-Int-Policy'
    params = {'PolicyID': 'P-4711'}
    prim = {'pxObjClass': cls, 'pzStatus': 'valid'}
    v = lambda **kw: dict(params=dict(params), primary=dict(prim, **kw), primaryClass=cls)

    def body():
        ms = g.dt(cls + ' PolicyMockGET', rs, 'D_AcmePolicyByID', [
            ('Set .PolicyID', 1, v(PolicyID='P-4711')),
            ('Set .Status', 0, v(PolicyID='P-4711', Status='ACTIVE')),
            ('Set .Premium', 1, v(PolicyID='P-4711', Status='ACTIVE', Premium='1240.00')),
        ], **v(PolicyID='P-4711', Status='ACTIVE', Premium='1240.00'))
        ms += g.dt(cls + ' PolicyResponseJSON', rs, 'D_AcmePolicyByID', [
            ('Set .Version', 0, v(PolicyID='P-4711', Status='ACTIVE', Premium='1240.00', Version='3')),
        ], **v(PolicyID='P-4711', Status='ACTIVE', Premium='1240.00', Version='3'))
        return ms

    g.dp_load('D_AcmePolicyByID', rs, 'thread', body, key_params=params, **v())
    return g.rows


def datasets():
    dv = scenario_dp_values()
    fail = copy.deepcopy(dv)
    for r in fail:
        if r['type'] == 'Action End' and r['step'] == '2':
            r['status'] = 'FAIL'
            r['info'] = 'Property not found: Param.executionMode'
    return {
        'Open a case - Acme Claims (synthetic)': scenario_open_case(),
        'D_AcmePolicyByID with page values (synthetic)': dv,
        'Same Data Page with FAIL on step 2 (synthetic)': fail,
    }


if __name__ == '__main__':
    for k, rows in datasets().items():
        print(len(rows), k)
