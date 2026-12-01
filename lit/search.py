import json,sys,time,urllib.request,urllib.parse,datetime
Q=[l.strip().split("|",1) for l in open(sys.argv[1]) if l.strip()]
def get(u):
    for i in range(3):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"lit-search/1.0"}),timeout=40))
        except Exception as e: err=e; time.sleep(3)
    return {"error":str(err)}
out=[]
for tag,q in Q:
    qq=urllib.parse.quote(q)
    c=get(f"https://api.crossref.org/works?rows=8&query.bibliographic={qq}&filter=from-pub-date:2018-01-01&select=DOI,title,author,issued,container-title")
    o=get(f"https://api.openalex.org/works?search={qq}&filter=from_publication_date:2018-01-01&per-page=8&select=doi,title,publication_year,authorships,cited_by_count")
    cr=c.get("message",{}); 
    out.append({"tag":tag,"q":q,"date":str(datetime.date.today()),
      "cr_total":cr.get("total-results"),"cr_items":[{"doi":i.get("DOI"),"t":(i.get("title") or [""])[0],"y":(i.get("issued",{}).get("date-parts") or [[None]])[0][0],"a":(i.get("author") or [{}])[0].get("family"),"v":(i.get("container-title") or [""])[0]} for i in cr.get("items",[])],
      "oa_total":(o.get("meta") or {}).get("count"),"oa_items":[{"doi":i.get("doi"),"t":i.get("title"),"y":i.get("publication_year"),"c":i.get("cited_by_count")} for i in o.get("results",[])]})
    time.sleep(1)
json.dump(out,open(sys.argv[2],"w"),indent=1)
for r in out: print(r["tag"],"|",r["q"],"| CR",r["cr_total"],"OA",r["oa_total"])
