import sys,json,urllib.request,urllib.parse
def get(u):
    r=urllib.request.Request(u,headers={"User-Agent":"lit-check/1.0"})
    return json.load(urllib.request.urlopen(r,timeout=30))
def brief(m):
    a=[(x.get('family') or x.get('name','')) for x in m.get('author',[])][:4]
    iss=(m.get('issued',{}).get('date-parts') or [[None]])[0][0]
    return f"{m.get('DOI')} | {(m.get('title') or [''])[0][:110]} | {','.join(a)} | {(m.get('container-title') or [''])[0][:40]} | {iss} v{m.get('volume')} i{m.get('issue')} p{m.get('page') or m.get('article-number')}"
if sys.argv[1]=="doi":
    for d in sys.argv[2:]:
        try: print("OK ",brief(get("https://api.crossref.org/works/"+urllib.parse.quote(d))["message"]))
        except Exception as e: print("FAIL",d,e)
else:
    for q in sys.argv[2:]:
        print("Q:",q)
        try:
            for m in get("https://api.crossref.org/works?rows=3&query.bibliographic="+urllib.parse.quote(q))["message"]["items"]: print("   ",brief(m))
        except Exception as e: print("  ERR",e)
