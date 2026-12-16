"""리포트 데이터 암호화·복호화 (AES-256-GCM, 키는 비밀번호에서 PBKDF2-SHA256으로 만듦).

브라우저(assets/app.js)의 unlock()과 같은 형식을 씁니다. 한쪽을 바꾸면 다른 쪽도 바꿔야 합니다.
"""
import base64
import gzip
import json
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITER = 600_000
PUBLIC = "PUBLIC"   # REPORT_PASSWORD를 이 값으로 두면 암호화하지 않고 누구나 볼 수 있게 저장합니다.
b64 = lambda b: base64.b64encode(b).decode()


def _key(password, salt, iterations):
    return PBKDF2HMAC(hashes.SHA256(), 32, salt, iterations).derive(password.encode("utf-8"))


def seal(obj, password, path):
    if password == PUBLIC:
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"v": 1, "plain": obj}, f, ensure_ascii=False, separators=(",", ":"))
        return
    raw = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9)
    salt, iv = os.urandom(16), os.urandom(12)
    ct = AESGCM(_key(password, salt, ITER)).encrypt(iv, raw, None)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"v": 1, "iter": ITER, "salt": b64(salt), "iv": b64(iv), "ct": b64(ct)}, f)


def unseal(password, path):
    """복호화한 내용을 돌려줍니다. 비밀번호가 다르면 None."""
    with open(path, encoding="utf-8") as f:
        box = json.load(f)
    if "plain" in box:
        return box["plain"]
    d = base64.b64decode
    try:
        raw = AESGCM(_key(password, d(box["salt"]), box["iter"])).decrypt(d(box["iv"]), d(box["ct"]), None)
    except InvalidTag:
        return None
    return json.loads(gzip.decompress(raw))
