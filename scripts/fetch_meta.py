"""
닥스메디 메타 협력광고 데이터 수집기 (Meta Marketing API → data/report.enc)

네이버 스마트스토어 협력광고는 일반 픽셀이 아니라 네이버가 공유한 카탈로그 세그먼트로 전환을 잡습니다.
그래서 구매·매출·장바구니·상품 조회는 catalog_segment_actions / catalog_segment_value에서 읽습니다.

이 저장소와 Actions 로그는 공개이므로
  - 수집한 데이터는 비밀번호로 암호화한 data/report.enc 하나만 저장합니다.
  - 계정명·광고비·매출은 로그에 찍지 않습니다.

환경변수
  META_ACCESS_TOKEN   시스템 사용자 토큰 (ads_read 권한) — 저장소 Secret
  REPORT_PASSWORD     리포트를 여는 비밀번호 (12자 이상) — 저장소 Secret
                      PUBLIC으로 두면 비밀번호 없이 누구나 볼 수 있게 저장합니다.
  META_AD_ACCOUNT_ID  광고계정 ID (선택). 비우면 토큰으로 볼 수 있는 계정이 1개일 때 그 계정 사용
  FETCH_DAYS          다시 불러올 최근 일수 (기본 30, 저장된 데이터가 없으면 자동으로 180)
  META_API_VERSION    Graph API 버전 (비우면 자동 선택)
"""
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

import vault

VERSIONS = [v for v in [os.environ.get("META_API_VERSION", "").strip()] if v] or ["v26.0", "v25.0", "v24.0", "v23.0"]
TOKEN = os.environ.get("META_ACCESS_TOKEN", "").strip()
PASSWORD = os.environ.get("REPORT_PASSWORD", "").strip()
ACCOUNT = os.environ.get("META_AD_ACCOUNT_ID", "").strip().removeprefix("act_")
DAYS = max(1, int(os.environ.get("FETCH_DAYS") or 30))
HOST = os.environ.get("META_GRAPH_HOST", "https://graph.facebook.com")   # 테스트용으로만 바꿉니다
GRAPH = f"{HOST}/{VERSIONS[0]}"
VAULT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "report.enc")
STORE = {}   # 이름 → 내용. 평문은 메모리에만 두고 디스크에는 암호화해서만 씁니다.
KST = ZoneInfo("Asia/Seoul")

# 협력광고 전환 (카탈로그 세그먼트) — 통합(omni) 값이 있으면 그것을, 없으면 다음 후보를 씁니다.
SEGMENT_KEYS = {
    "purchases": ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"],
    "add_to_cart": ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"],
    "view_content": ["omni_view_content", "view_content", "offsite_conversion.fb_pixel_view_content"],
}
# 일반 광고 반응
ACTION_KEYS = {
    "lpv": ["omni_landing_page_view", "landing_page_view"],
    "video_3s": ["video_view"],
    "reactions": ["post_reaction"],
    "comments": ["comment"],
    "saves": ["onsite_conversion.post_save", "post_save"],
    "shares": ["post"],
}
SEGMENT_FIELDS = ["catalog_segment_actions", "catalog_segment_value"]
BASE_FIELDS = ["impressions", "reach", "inline_link_clicks", "clicks", "spend"]
DAILY_FIELDS = BASE_FIELDS + ["actions", "video_thruplay_watched_actions"] + SEGMENT_FIELDS


class BadRequest(Exception):
    """지원하지 않는 필드·조합·버전 요청."""


class TooBig(Exception):
    pass


def die(msg):
    print(f"::error::{msg}")
    sys.exit(1)


def get(url, params=None):
    """GET 요청. 호출 한도·서버 오류는 기다렸다가 재시도하고, 데이터 과다는 TooBig으로 알립니다."""
    if params is not None:
        url = url + "?" + urllib.parse.urlencode({**params, "access_token": TOKEN})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "ignore")
            try:
                err = json.loads(raw).get("error", {})
            except ValueError:
                err = {}
            code, sub, msg = err.get("code"), err.get("error_subcode"), err.get("message", raw[:200])
            print(f"  [Meta {e.code}] code={code} sub={sub} {msg}")
            if sub == 1487534 or "reduce the amount of data" in msg.lower():
                raise TooBig(msg)
            if code == 190:
                die("토큰이 만료됐거나 잘못됐습니다. Secret META_ACCESS_TOKEN을 다시 등록하세요.")
            if code in (10, 200, 294):
                die(f"권한이 없습니다: {msg} — 시스템 사용자에 광고계정을 할당하고 ads_read 권한으로 토큰을 만드세요.")
            if code in (1, 2, 4, 17, 32, 613, 80000, 80004) or e.code >= 500:
                if code == 1 and attempt >= 1:
                    raise TooBig(msg)
                wait = min(300, 60 * (attempt + 1))
                print(f"  호출 한도/일시 오류 → {wait}초 뒤 재시도")
                time.sleep(wait)
                continue
            if code in (100, 2635, 2500, 3018):
                raise BadRequest(msg)
            die(f"Meta API 오류: {msg}")
        except urllib.error.URLError as e:
            time.sleep(20 * (attempt + 1))
            print(f"  네트워크 오류 {e.reason} → 재시도")
    die("재시도 한도를 넘었습니다.")


def get_all(url, params):
    page = get(url, params)
    rows = list(page.get("data", []))
    while page.get("paging", {}).get("next"):
        page = get(page["paging"]["next"])
        rows += page.get("data", [])
    return rows


def first_value(items, keys):
    if not items:
        return 0.0
    found = {a.get("action_type"): a.get("value") for a in items}
    for k in keys:
        if k in found:
            return float(found[k] or 0)
    return 0.0


def to_metrics(r, slim=False):
    acts, seg, val = r.get("actions"), r.get("catalog_segment_actions"), r.get("catalog_segment_value")
    m = {
        "spend": round(float(r.get("spend") or 0)),
        "impressions": int(r.get("impressions") or 0),
        "clicks": int(r.get("inline_link_clicks") or 0),   # 링크 클릭
        "purchases": first_value(seg, SEGMENT_KEYS["purchases"]),
        "revenue": round(first_value(val, SEGMENT_KEYS["purchases"])),
    }
    if slim:
        return m
    m.update({
        "reach": int(r.get("reach") or 0),
        "all_clicks": int(r.get("clicks") or 0),
        "add_to_cart": first_value(seg, SEGMENT_KEYS["add_to_cart"]),
        "atc_value": round(first_value(val, SEGMENT_KEYS["add_to_cart"])),
        "view_content": first_value(seg, SEGMENT_KEYS["view_content"]),
        "thruplay": first_value(r.get("video_thruplay_watched_actions"), ["video_view"]),
    })
    for k, keys in ACTION_KEYS.items():
        m[k] = first_value(acts, keys)
    return m


def date_chunks(since, until, size):
    s = since
    while s <= until:
        e = min(until, s + dt.timedelta(days=size - 1))
        yield s, e
        s = e + dt.timedelta(days=1)


def fetch_insights(s, e, level, fields, breakdowns=None):
    params = {"level": level, "fields": ",".join(fields), "time_increment": 1, "limit": 250,
              "time_range": json.dumps({"since": s.isoformat(), "until": e.isoformat()})}
    if breakdowns:
        params["breakdowns"] = breakdowns
    try:
        rows = get_all(f"{GRAPH}/act_{ACCOUNT}/insights", params)
    except TooBig:
        n = (e - s).days + 1
        if n == 1:
            die(f"{s} 하루치 요청도 거절됐습니다. 잠시 뒤 다시 실행하세요.")
        mid = s + dt.timedelta(days=n // 2 - 1)
        print(f"  요청이 커서 둘로 나눔: {s}~{mid}, {mid + dt.timedelta(days=1)}~{e}")
        return fetch_insights(s, mid, level, fields, breakdowns) + \
            fetch_insights(mid + dt.timedelta(days=1), e, level, fields, breakdowns)
    print(f"  {level} {breakdowns or ''} {s}~{e}: {len(rows)}행")
    return rows


def insights(since, until, level, fields, breakdowns=None, chunk=30):
    out = []
    for s, e in date_chunks(since, until, chunk):
        out += fetch_insights(s, e, level, fields, breakdowns)
    return out


def breakdown_insights(since, until, level, ids, breakdowns):
    """연령·지면별 조회. 협력광고 전환을 나눠 주지 않으면 광고비·클릭만 받습니다."""
    try:
        return insights(since, until, level, ids + BASE_FIELDS + SEGMENT_FIELDS, breakdowns)
    except BadRequest as e:
        print(f"  {breakdowns}: 협력광고 전환은 이 기준으로 제공되지 않음 → 광고비·클릭만 수집 ({e})")
        return insights(since, until, level, ids + BASE_FIELDS, breakdowns)


def read(name, default):
    return STORE.get(name, default)


def write(name, obj):
    STORE[name] = obj


def find_accounts():
    last = None
    for v in VERSIONS:
        try:
            return get_all(f"{HOST}/{v}/me/adaccounts", {"fields": "account_id", "limit": 100})
        except BadRequest as e:
            last = e
    die(f"요청이 거절됐습니다: {last}")


def pick_version():
    """필요한 필드를 모두 지원하는 API 버전을 고릅니다."""
    global GRAPH
    last = None
    for v in VERSIONS:
        GRAPH = f"{HOST}/{v}"
        try:
            get(f"{GRAPH}/act_{ACCOUNT}/insights",
                {"level": "account", "fields": ",".join(DAILY_FIELDS), "date_preset": "yesterday"})
            print(f"API 버전 {v}")
            return
        except BadRequest as e:
            last = e
    die(f"요청이 거절됐습니다: {last}")


def replace_window(old, new, since, until, sort_key):
    """다시 받은 기간은 통째로 교체합니다 (늦게 잡히는 전환을 반영하기 위해)."""
    a, b = since.isoformat(), until.isoformat()
    rows = [r for r in old if not (a <= r["date"] <= b)] + new
    return sorted(rows, key=sort_key)


def lookup(edge, ids, fields):
    """id 목록으로 캠페인·광고세트·광고 정보를 묶어서 조회."""
    found, ids, size = [], list(ids), 50
    i = 0
    while i < len(ids):
        part = ids[i:i + size]
        try:
            found += get_all(f"{GRAPH}/act_{ACCOUNT}/{edge}", {
                "fields": fields, "limit": size,
                "filtering": json.dumps([{"field": "id", "operator": "IN", "value": part}])})
            i += len(part)
        except TooBig:
            if size == 1:
                i += 1
                continue
            size = max(1, size // 5)
    return found


def thumbnail(creative, image_map):
    spec = creative.get("object_story_spec") or {}
    link = spec.get("link_data") or {}
    for h in [creative.get("image_hash"), link.get("image_hash")]:
        if h and image_map.get(h):
            return image_map[h]
    return (creative.get("image_url") or link.get("picture")
            or (spec.get("video_data") or {}).get("image_url")
            or creative.get("thumbnail_url"))


def main():
    global ACCOUNT, DAYS
    if not TOKEN:
        die("META_ACCESS_TOKEN이 없습니다. Settings › Secrets and variables › Actions에 등록하세요.")
    if PASSWORD != vault.PUBLIC and len(PASSWORD) < 12:
        die("REPORT_PASSWORD가 없거나 12자보다 짧습니다. Settings › Secrets and variables › Actions에 12자 이상으로 등록하세요.")
    if not ACCOUNT:
        accounts = find_accounts()
        if not accounts:
            die("이 토큰으로 볼 수 있는 광고계정이 없습니다. 시스템 사용자에 광고계정을 할당했는지 확인하세요.")
        if len(accounts) > 1:
            die("이 토큰으로 볼 수 있는 광고계정이 여러 개입니다. Variables에 META_AD_ACCOUNT_ID를 등록하세요.")
        ACCOUNT = str(accounts[0]["account_id"])
    print(f"::add-mask::{ACCOUNT}")

    old = vault.unseal(PASSWORD, VAULT) if os.path.exists(VAULT) else None
    if old:
        if old.get("meta", {}).get("account_id") not in (None, ACCOUNT):
            print("광고계정이 바뀌어 처음부터 다시 받습니다.")
            old = None
        else:
            STORE.update(old)
    elif os.path.exists(VAULT):
        print("비밀번호가 바뀌어 처음부터 다시 받습니다.")
    if not old:
        DAYS = max(DAYS, 180)

    pick_version()
    acct = get(f"{GRAPH}/act_{ACCOUNT}", {"fields": "name,currency,timezone_name"})
    today = dt.datetime.now(ZoneInfo(acct.get("timezone_name") or "Asia/Seoul")).date()
    since, until = today - dt.timedelta(days=DAYS - 1), today
    print(f"수집 기간 {since} ~ {until}")

    # 1) 광고 × 일자
    ids = ["campaign_id", "campaign_name", "adset_id", "adset_name", "ad_id", "ad_name"]
    rows, types, plain_purchase = [], set(), False
    for r in insights(since, until, "ad", ids + DAILY_FIELDS, chunk=14):
        types |= {a.get("action_type") for a in r.get("catalog_segment_actions") or []}
        plain_purchase |= first_value(r.get("actions"), SEGMENT_KEYS["purchases"]) > 0
        rows.append({"date": r["date_start"], "campaign_id": r.get("campaign_id"), "campaign": r.get("campaign_name", ""),
                     "adset_id": r.get("adset_id"), "adset": r.get("adset_name", ""),
                     "ad_id": r.get("ad_id"), "ad": r.get("ad_name", ""), **to_metrics(r)})
    print("협력광고 전환 항목:", ", ".join(sorted(t for t in types if t)) or "없음")
    daily = replace_window(read("daily", []), rows, since, until, lambda x: (x["date"], x["ad_id"] or ""))
    write("daily", daily)

    # 2) 광고세트 × 연령 × 성별 (제품별로 거를 수 있게 광고세트 단위)
    rows = []
    for r in breakdown_insights(since, until, "adset", ["adset_id"], "age,gender"):
        m = to_metrics(r, slim=True)
        if m["spend"] or m["impressions"]:
            rows.append({"date": r["date_start"], "adset_id": r.get("adset_id"),
                         "age": r.get("age"), "gender": r.get("gender"), **m})
    write("age_gender", replace_window(read("age_gender", []), rows, since, until,
                                            lambda x: (x["date"], x["adset_id"] or "", x["age"] or "", x["gender"] or "")))

    # 3) 노출 위치 (계정 단위)
    rows = []
    for r in breakdown_insights(since, until, "account", [], "publisher_platform,platform_position"):
        m = to_metrics(r, slim=True)
        if m["spend"] or m["impressions"]:
            rows.append({"date": r["date_start"], "platform": r.get("publisher_platform"),
                         "position": r.get("platform_position"), **m})
    write("placement", replace_window(read("placement", []), rows, since, until,
                                           lambda x: (x["date"], x["platform"] or "", x["position"] or "")))

    # 4) 캠페인·광고세트·광고 정보
    campaigns = read("campaigns", {})
    for c in lookup("campaigns", {r["campaign_id"] for r in daily if r.get("campaign_id")},
                    "id,name,objective,effective_status"):
        campaigns[c["id"]] = {"name": c.get("name"), "objective": c.get("objective"), "status": c.get("effective_status")}
    write("campaigns", campaigns)

    adsets = read("adsets", {})
    for a in lookup("adsets", {r["adset_id"] for r in daily if r.get("adset_id")},
                    "id,name,campaign_id,optimization_goal,promoted_object,effective_status"):
        adsets[a["id"]] = {"name": a.get("name"), "campaign_id": a.get("campaign_id"),
                           "goal": a.get("optimization_goal"),
                           "event": (a.get("promoted_object") or {}).get("custom_event_type"),
                           "status": a.get("effective_status")}
    write("adsets", adsets)

    ads = read("ads", {})
    recent = {r["ad_id"] for r in rows_in(daily, since) if r.get("ad_id")} | (
        {r["ad_id"] for r in daily if r.get("ad_id")} - set(ads))
    listed = lookup("ads", recent, "id,name,effective_status,created_time,"
                    "creative.thumbnail_width(600).thumbnail_height(600)"
                    "{thumbnail_url,image_url,image_hash,video_id,object_story_spec}")
    hashes = set()
    for a in listed:
        c = a.get("creative") or {}
        hashes |= {h for h in [c.get("image_hash"), ((c.get("object_story_spec") or {}).get("link_data") or {}).get("image_hash")] if h}
    image_map = {}
    hashes = sorted(hashes)
    for i in range(0, len(hashes), 25):
        try:
            for img in get_all(f"{GRAPH}/act_{ACCOUNT}/adimages", {"hashes": json.dumps(hashes[i:i + 25]), "fields": "hash,url"}):
                image_map[img.get("hash")] = img.get("url")
        except TooBig:
            pass
    for a in listed:
        c = a.get("creative") or {}
        ads[a["id"]] = {"name": a.get("name"), "status": a.get("effective_status"),
                        "created": (a.get("created_time") or "")[:10],
                        "video": bool(c.get("video_id") or (c.get("object_story_spec") or {}).get("video_data")),
                        "thumb": thumbnail(c, image_map)}
    write("ads", ads)

    has = lambda rs: any(r.get("purchases") or r.get("revenue") for r in rs)
    write("meta", {"account_id": ACCOUNT, "account_name": acct.get("name"), "currency": acct.get("currency"),
                   "updated_at": dt.datetime.now(KST).strftime("%Y-%m-%d %H:%M"),
                   "first_date": daily[0]["date"] if daily else None,
                   "last_date": daily[-1]["date"] if daily else None,
                   # 화면 안내용: 협력광고 전환이 잡히는지, 연령·지면별로도 나뉘는지
                   "has_sales": has(daily), "plain_purchase": bool(plain_purchase and not has(daily)),
                   "age_sales": has(read("age_gender", [])), "place_sales": has(read("placement", []))})
    os.makedirs(os.path.dirname(VAULT), exist_ok=True)
    vault.seal(STORE, PASSWORD, VAULT)
    print(f"완료 — 일별 {len(daily)}행, 소재 {len(ads)}개 ({'공개' if PASSWORD == vault.PUBLIC else '암호화'} 저장)")


def rows_in(rows, since):
    s = since.isoformat()
    return [r for r in rows if r["date"] >= s]


if __name__ == "__main__":
    try:
        main()
    except BadRequest as e:
        die(f"Meta가 요청을 거절했습니다: {e}")
