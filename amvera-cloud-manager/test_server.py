import unittest, unittest.mock as mock, json, threading, urllib.request, urllib.error, base64
import server as s
class MockUpstream:
    def __init__(self,region): self.region=region
    def connect(self): return self
    def tools(self): return {x:{'name':x,'inputSchema':{}} for x in s.READ|s.WRITE}
    def call(self,name,args): return {'name':name,'args':args}
class Tests(unittest.TestCase):
    def setUp(self):
        self.p=mock.patch.multiple(s,TOKEN='test-amvera-token',MCP_KEY='mock-mcp-secret',ADMIN='mock-admin-password',ORIGIN='https://private.example',WRITES=False,Upstream=MockUpstream)
        self.p.start(); s.PENDING.clear()
    def tearDown(self): self.p.stop()
    def test_read(self): self.assertEqual(s.read('msk0','listProjects',{})['name'],'listProjects')
    def test_delete_blocked(self):
        with self.assertRaises(s.SafeError): s.read('msk0','deleteProject',{})
        with mock.patch.object(s,'WRITES',True):
            with self.assertRaises(s.SafeError): s.prepare('msk0','deleteProject',{})
    def test_default_readonly(self):
        with self.assertRaises(s.SafeError): s.prepare('msk0','restartProject',{})
    def test_confirm_once(self):
        with mock.patch.object(s,'WRITES',True):
            p=s.prepare('msk0','restartProject',{'project':'example'}); self.assertEqual(p['status'],'awaiting_owner_approval'); self.assertEqual(s.approve(p['approval_id'])['args'],{'project':'example'})
            with self.assertRaises(s.SafeError): s.approve(p['approval_id'])
    def test_secret(self):
        self.assertNotIn(s.TOKEN,json.dumps(s.clean({'x':s.TOKEN,'token':'foo'})))
        with self.assertRaises(s.SafeError): s.validate_args({'x':s.TOKEN})
    def test_sensitive_paths(self):
        for args in [{'filePath':'/local/file'},{'path':'repo/.env.production'}]:
            with self.assertRaises(s.SafeError): s.validate_args(args)
    def test_http(self):
        http=s.ThreadingHTTPServer(('127.0.0.1',0),s.Handler); t=threading.Thread(target=http.serve_forever,daemon=True);t.start(); url='http://127.0.0.1:'+str(http.server_port)
        def request(path,auth=None,body=None,extra={}):
            headers=dict(extra)
            if auth: headers['Authorization']=auth
            if body is not None: headers['Content-Type']='application/json'
            return urllib.request.urlopen(urllib.request.Request(url+path,headers=headers,data=json.dumps(body).encode() if body is not None else None))
        try:
            with self.assertRaises(urllib.error.HTTPError) as e: request('/')
            self.assertEqual(e.exception.code,401)
            with self.assertRaises(urllib.error.HTTPError) as e: request('/api/pending','Bearer '+s.MCP_KEY)
            self.assertEqual(e.exception.code,401)
            res=request('/mcp','Bearer '+s.MCP_KEY,{'jsonrpc':'2.0','id':1,'method':'tools/list'}); self.assertEqual(len(json.load(res)['result']['tools']),2)
            basic='Basic '+base64.b64encode(('admin:'+s.ADMIN).encode()).decode()
            for route in ['/?source=chatgpt','/dashboard','/dashboard/?source=chatgpt','/index.html']:
                with request(route,basic) as r:
                    self.assertEqual(r.status,200)
                    self.assertIn(b'Amvera Cloud Manager',r.read())
            with self.assertRaises(urllib.error.HTTPError) as e: request('/dashboard?source=chatgpt')
            self.assertEqual(e.exception.code,401)
            with self.assertRaises(urllib.error.HTTPError) as e: request('/api/approve',basic,{'id':'x'})
            self.assertEqual(e.exception.code,403)
            payload={'name':'amvera_read','arguments':{'region':'msk0','tool':'listProjects','arguments':{}}}
            for headers in [
                {'Origin':s.ORIGIN,'X-CSRF-Token':s.CSRF},
                {'Sec-Fetch-Site':'same-origin','X-CSRF-Token':s.CSRF},
                {'Origin':'null','Sec-Fetch-Site':'same-origin','X-CSRF-Token':s.CSRF}
            ]:
                with request('/api/call',basic,payload,headers) as r:
                    self.assertEqual(json.load(r)['name'],'listProjects')
            for headers in [
                {'Origin':'https://evil.example','X-CSRF-Token':s.CSRF},
                {'Origin':'null','X-CSRF-Token':s.CSRF},
                {'Origin':s.ORIGIN,'Sec-Fetch-Site':'cross-site','X-CSRF-Token':s.CSRF},
                {'Origin':s.ORIGIN,'X-CSRF-Token':'invalid'}
            ]:
                with self.assertRaises(urllib.error.HTTPError) as e:
                    request('/api/call',basic,payload,headers)
                self.assertEqual(e.exception.code,403)
        finally: http.shutdown();http.server_close();t.join()
    def test_network_diagnostics(self):
        actual=self.p
        # The real transport is not used by other unit tests.
        actual.stop()
        try:
            with mock.patch.object(s,'TOKEN','test-token-not-for-output'):
                for cause,expected in [(s.socket.gaierror(-2,'private details'),'DNS'),(TimeoutError('private details'),'тайм-аут'),(s.ssl.SSLError('private details'),'TLS')]:
                    with mock.patch.object(s.OPENER,'open',side_effect=s.urllib.error.URLError(cause)):
                        with self.assertRaises(s.SafeError) as err: s.Upstream('msk0').connect()
                        self.assertIn(expected,str(err.exception))
                        self.assertNotIn('private details',str(err.exception))
        finally:
            actual.start()
    def test_locked(self):
        http=s.ThreadingHTTPServer(('127.0.0.1',0),s.Locked); t=threading.Thread(target=http.serve_forever,daemon=True);t.start();url='http://127.0.0.1:'+str(http.server_port)
        try:
            with urllib.request.urlopen(url+'/health') as r: self.assertEqual(r.status,200)
            for path in ['/','/mcp','/api/pending']:
                with self.assertRaises(urllib.error.HTTPError) as e: urllib.request.urlopen(url+path)
                self.assertEqual(e.exception.code,503)
        finally: http.shutdown();http.server_close();t.join()
if __name__=='__main__': unittest.main()
