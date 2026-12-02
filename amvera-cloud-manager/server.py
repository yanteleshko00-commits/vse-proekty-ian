import os, json, base64, hmac, secrets, time, threading, urllib.request, urllib.error, re, socket, ssl, http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REGIONS={'msk0':'https://openmcp.msk0.amvera.ru/mcp','waw0':'https://openmcp.waw0.amvera.ru/mcp','msk1':'https://openmcp.msk1.amvera.ru/mcp'}
if os.getenv('ENABLE_UNVERIFIED_REGIONS')=='true':
    REGIONS.update(msk1='https://openmcp.msk1.amvera.ru/mcp',mia0='https://openmcp.mia0.amvera.ru/mcp')
READ=frozenset('listProjects getProject getBuildLogs getRunLogs getEventLogs getCommitHistory listFiles listDomains'.split())
WRITE=frozenset('uploadFiles rebuildProject restartProject createDomain deleteDomain'.split())
MAX=4*1024*1024
TOKEN=os.getenv('AMVERA_TOKEN','').strip()
if TOKEN.lower().startswith('bearer '): TOKEN=TOKEN[7:].strip()
MCP_KEY=os.getenv('MCP_ACCESS_TOKEN','')
ADMIN=os.getenv('ADMIN_PASSWORD','')
ORIGIN=(os.getenv('PUBLIC_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL') or '').rstrip('/')
WRITES=os.getenv('ENABLE_WRITES')=='true'
CSRF=hmac.digest(ADMIN.encode(),b'amvera-dashboard-csrf-v2','sha256').hex() if ADMIN else secrets.token_urlsafe(32)
PENDING={}
LOCK=threading.Lock()
class SafeError(Exception): pass

def clean(x):
    if isinstance(x,str):
        for s in (TOKEN,MCP_KEY,ADMIN):
            if s:
                for v in (s,base64.b64encode(s.encode()).decode(),base64.urlsafe_b64encode(s.encode()).decode()): x=x.replace(v,'[REDACTED]')
        return x
    if isinstance(x,list): return [clean(v) for v in x]
    if isinstance(x,dict): return {clean(k):clean(v) for k,v in x.items() if k.lower() not in {'authorization','token','accesstoken','access_token','secret','password','amvera_token'}}
    return x

def validate_args(x):
    if not isinstance(x,dict): raise SafeError('Arguments must be an object')
    def walk(v):
        if isinstance(v,dict):
            for k,val in v.items():
                if k.lower() in {'filepath','amvera_token','authorization','token','password','secret','access_token'}: raise SafeError('Unsafe argument')
                walk(val)
        elif isinstance(v,list):
            for a in v: walk(a)
        elif isinstance(v,str):
            if re.search(r'(^|[/\\])(?:\.env(?:\.[^/\\]*)?|\.git|id_rsa|id_ed25519|credentials\.json)(?:$|[/\\])',v,re.I): raise SafeError('Sensitive path prohibited')
            if clean(v)!=v: raise SafeError('Secret in arguments prohibited')
    walk(x)
    if len(json.dumps(x).encode())>MAX//2: raise SafeError('Arguments too large')
    return x

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=urllib.request.build_opener(NoRedirect())
class Upstream:
    def __init__(self,region):
        if region not in REGIONS: raise SafeError('Unknown or disabled region')
        if not TOKEN: raise SafeError('AMVERA_TOKEN is not configured')
        if any(ch.isspace() for ch in TOKEN): raise SafeError('AMVERA_TOKEN содержит пробелы или переносы строк')
        self.url=REGIONS[region]; self.session=None; self.version=None; self.i=0
    def rpc(self,method,params=None,notification=False):
        self.i+=1; message={'jsonrpc':'2.0','method':method}
        if not notification: message['id']=self.i
        if params is not None: message['params']=params
        headers={'Authorization':'Bearer '+TOKEN,'Content-Type':'application/json','Accept':'application/json, text/event-stream','User-Agent':'AmveraCloudManager/0.1.2'}
        if self.session: headers['Mcp-Session-Id']=self.session
        if self.version: headers['MCP-Protocol-Version']=self.version
        try:
            with OPENER.open(urllib.request.Request(self.url,data=json.dumps(message).encode(),headers=headers,method='POST'),timeout=12) as r:
                self.session=r.headers.get('Mcp-Session-Id') or self.session
                if notification: return None
                if 'text/event-stream' in r.headers.get('Content-Type',''):
                    parts=[]; total=0; obj=None
                    while True:
                        line=r.readline(MAX+1); total+=len(line)
                        if total>MAX: raise SafeError('Response too large')
                        if not line: break
                        line=line.decode('utf-8').rstrip('\r\n')
                        if line.startswith('data:'): parts.append(line[5:].lstrip())
                        elif not line and parts:
                            obj=json.loads('\n'.join(parts)); parts=[]
                            if obj.get('id')==self.i: break
                    if not obj or obj.get('id')!=self.i: raise SafeError('No matching MCP response')
                else:
                    raw=r.read(MAX+1)
                    if len(raw)>MAX: raise SafeError('Response too large')
                    obj=json.loads(raw)
                if obj.get('id')!=self.i or 'error' in obj: raise SafeError('Amvera отклонила MCP-запрос: '+method)
                return obj['result']
        except urllib.error.HTTPError as e: raise SafeError(f'Amvera HTTP {e.code} ({method})'+(' — проверьте токен Amvera' if e.code in (401,403) else '')) from None
        except SafeError: raise
        except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
            cause=e.reason if isinstance(e,urllib.error.URLError) else e
            if isinstance(cause,socket.gaierror): detail='DNS: имя регионального сервера не разрешается'
            elif isinstance(cause,ssl.SSLError): detail='TLS: не удалось установить защищённое соединение'
            elif isinstance(cause,(TimeoutError,socket.timeout)): detail='тайм-аут соединения с Amvera'
            elif isinstance(cause,ConnectionRefusedError): detail='сервер Amvera отклонил сетевое соединение'
            elif isinstance(cause,(ConnectionResetError,http.client.RemoteDisconnected)): detail='сервер Amvera разорвал соединение'
            else: detail='сетевая ошибка '+type(cause).__name__
            raise SafeError('Amvera: '+detail+' ('+method+')') from None
        except (json.JSONDecodeError,UnicodeDecodeError): raise SafeError('Amvera вернула ответ не в формате MCP JSON ('+method+')') from None
        except Exception as e: raise SafeError('Ошибка обработки MCP: '+type(e).__name__+' ('+method+')') from None
    def connect(self):
        r=self.rpc('initialize',{'protocolVersion':'2025-03-26','capabilities':{},'clientInfo':{'name':'Amvera Cloud Manager','version':'0.1.1'}})
        self.version=r.get('protocolVersion','2025-03-26'); self.rpc('notifications/initialized',notification=True)
        return self
    def tools(self):
        found={}; cursor=None
        for _ in range(10):
            r=self.rpc('tools/list',{'cursor':cursor} if cursor else {})
            for t in r.get('tools',[]):
                if t.get('name') in READ|WRITE: found[t['name']]={'name':t['name'],'inputSchema':t.get('inputSchema',{})}
            cursor=r.get('nextCursor')
            if not cursor: return found
        raise SafeError('Too many tool pages')
    def call(self,name,args):
        if name not in READ|WRITE or name not in self.tools(): raise SafeError('Tool unavailable or forbidden')
        return clean(self.rpc('tools/call',{'name':name,'arguments':validate_args(args)}))

def discovery(region):
    return clean(list(Upstream(region).connect().tools().values()))
def read(region,name,args):
    if name not in READ: raise SafeError('Read tool not permitted')
    return Upstream(region).connect().call(name,args)
def prepare(region,name,args):
    if not WRITES: raise SafeError('Writes disabled by server configuration')
    if name not in WRITE or region not in REGIONS: raise SafeError('Operation prohibited')
    validate_args(args)
    if name not in Upstream(region).connect().tools(): raise SafeError('Tool not advertised by upstream')
    with LOCK:
        now=time.monotonic()
        for k in list(PENDING):
            if PENDING[k]['expires']<now: del PENDING[k]
        if len(PENDING)>=32: raise SafeError('Too many pending changes')
        key=secrets.token_urlsafe(18); PENDING[key]={'region':region,'tool':name,'arguments':args,'expires':now+300}
    return {'approval_id':key,'status':'awaiting_owner_approval','expires_in_seconds':300}
def pending():
    with LOCK: return clean([{'id':k,**{a:b for a,b in v.items() if a!='expires'}} for k,v in PENDING.items() if v['expires']>time.monotonic()])
def approve(key):
    if not WRITES: raise SafeError('Writes disabled')
    with LOCK: p=PENDING.pop(key,None)
    if not p or p['expires']<time.monotonic(): raise SafeError('Approval missing or expired')
    if p['tool'] not in WRITE: raise SafeError('Prohibited operation')
    return Upstream(p['region']).connect().call(p['tool'],p['arguments'])

def tool(name,desc,props,required,readonly):
    return {'name':name,'description':desc,'inputSchema':{'type':'object','properties':props,'required':required,'additionalProperties':False},'annotations':{'readOnlyHint':readonly,'destructiveHint':not readonly,'openWorldHint':True}}
REG={'type':'string','enum':list(REGIONS)}; ARGS={'type':'object'}
TOOLS=[tool('amvera_list_tools','Discover permitted Amvera tools and actual argument schemas',{'region':REG},['region'],True),tool('amvera_read','Read projects, logs, file names and domains. First discover schemas.',{'region':REG,'tool':{'type':'string','enum':sorted(READ)},'arguments':ARGS},['region','tool','arguments'],True),tool('amvera_prepare_change','Prepare a change for independent owner approval in the private dashboard. Never executes changes.',{'region':REG,'tool':{'type':'string','enum':sorted(WRITE)},'arguments':ARGS},['region','tool','arguments'],False)]
def dispatch(name,p):
    if name=='amvera_list_tools': return discovery(p['region'])
    if name=='amvera_read': return read(p['region'],p['tool'],p['arguments'])
    if name=='amvera_prepare_change': return prepare(p['region'],p['tool'],p['arguments'])
    raise SafeError('Unknown tool')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def setup(self):
        super().setup()
        self.connection.settimeout(35)
    def send(self,status,data,ctype='application/json',headers=None):
        raw=json.dumps(clean(data),ensure_ascii=False).encode() if ctype=='application/json' else data.encode()
        self.send_response(status); self.send_header('Content-Type',ctype); self.send_header('Content-Length',str(len(raw))); self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('X-Frame-Options','DENY'); self.send_header('Referrer-Policy','same-origin'); self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        for k,v in (headers or {}).items(): self.send_header(k,v)
        self.end_headers(); self.wfile.write(raw)
    def auth(self,mcp=False):
        value=self.headers.get('Authorization','')
        expected='Bearer '+MCP_KEY if mcp else 'Basic '+base64.b64encode(('admin:'+ADMIN).encode()).decode()
        if (MCP_KEY if mcp else ADMIN) and hmac.compare_digest(value,expected): return True
        self.send(401,{'error':'Unauthorized'},headers={'WWW-Authenticate':'Bearer' if mcp else 'Basic realm="Amvera Manager"'}); return False
    def do_GET(self):
        if self.path.partition('?')[0]=='/health': self.send(200,{'status':'ok'}); return
        if self.path.partition('?')[0]=='/mcp':
            if self.auth(True): self.send(405,{'error':'Use POST'},headers={'Allow':'POST'})
            return
        if not self.auth(): return
        if self.path.partition('?')[0] in ('/','/index.html','/dashboard','/dashboard/'): self.send(200,Path(__file__).with_name('index.html').read_text(),'text/html; charset=utf-8')
        elif self.path.partition('?')[0]=='/api/config': self.send(200,{'regions':list(REGIONS),'writes':WRITES,'csrf':CSRF})
        elif self.path.partition('?')[0]=='/api/pending': self.send(200,pending())
        else: self.send(404,{'error':'Not found'})
    def do_POST(self):
        mcp=self.path.partition('?')[0]=='/mcp'
        if not self.auth(mcp): return
        origin=self.headers.get('Origin')
        if mcp:
            if origin and origin!=ORIGIN: self.send(403,{'error':'Origin forbidden'}); return
        else:
            fetch_site=self.headers.get('Sec-Fetch-Site','')
            # Safari may omit Origin or send null when the previous page used no-referrer.
            # Only accept that case with the browser's same-origin signal and a valid CSRF token.
            same_origin=bool(ORIGIN) and (origin==ORIGIN or (origin in (None,'null') and fetch_site=='same-origin'))
            if fetch_site in ('cross-site','same-site') or not same_origin:
                self.send(403,{'error':'Origin forbidden','code':'ORIGIN_FORBIDDEN'}); return
            if not hmac.compare_digest(self.headers.get('X-CSRF-Token',''),CSRF):
                self.send(403,{'error':'CSRF check failed','code':'CSRF_REFRESH_REQUIRED'}); return
            if self.headers.get('Content-Type','').split(';',1)[0].strip().lower()!='application/json':
                self.send(415,{'error':'JSON content type required'}); return
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=MAX: raise SafeError('Invalid request size')
            p=json.loads(self.rfile.read(n))
            if not isinstance(p,dict): raise SafeError('Expected object')
            if mcp:
                method=p.get('method'); i=p.get('id'); args=p.get('params',{})
                if method=='initialize': result={'protocolVersion':'2025-03-26','capabilities':{'tools':{}},'serverInfo':{'name':'Amvera Cloud Manager','version':'0.1.1'}}
                elif method=='notifications/initialized': self.send_response(202); self.send_header('Content-Length','0'); self.end_headers(); return
                elif method=='ping': result={}
                elif method=='tools/list': result={'tools':TOOLS if WRITES else TOOLS[:2]}
                elif method=='tools/call':
                    try: result={'content':[{'type':'text','text':json.dumps(dispatch(args['name'],args['arguments']),ensure_ascii=False)}]}
                    except SafeError as e: result={'isError':True,'content':[{'type':'text','text':str(e)}]}
                else: self.send(200,{'jsonrpc':'2.0','id':i,'error':{'code':-32601,'message':'Method not found'}}); return
                self.send(200,{'jsonrpc':'2.0','id':i,'result':result})
            elif self.path.partition('?')[0]=='/api/call': self.send(200,dispatch(p['name'],p['arguments']))
            elif self.path.partition('?')[0]=='/api/approve': self.send(200,approve(p['id']))
            else: self.send(404,{'error':'Not found'})
        except SafeError as e: self.send(400,{'error':str(e)})
        except Exception: self.send(400,{'error':'Invalid request or protocol error'})

class Locked(Handler):
    def do_GET(self):
        if self.path.partition('?')[0]=='/health': self.send(200,{'status':'ok'})
        else: self.send(503,{'error':'Service locked. Complete server configuration in Render.'})
    def do_POST(self): self.send(503,{'error':'Service locked. Complete server configuration in Render.'})

if __name__=='__main__':
    valid=all([TOKEN,MCP_KEY,ADMIN,ORIGIN]) and len({TOKEN,MCP_KEY,ADMIN})==3 and min(len(MCP_KEY),len(ADMIN))>=24 and ORIGIN.startswith('https://')
    ThreadingHTTPServer(('0.0.0.0',int(os.getenv('PORT','10000'))),Handler if valid else Locked).serve_forever()
