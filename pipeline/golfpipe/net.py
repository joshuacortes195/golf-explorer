import time
import requests

session = requests.Session()
# plain client name, no personal info in here
session.headers["User-Agent"] = "golf-course-pipeline/1.0"


# download with retries, waits longer each time so we stay polite
def fetch(url, tries=6, wait=2, timeout=90, data=None):
    last = None
    for i in range(tries):
        try:
            r = session.post(url, data=data, timeout=timeout) if data else session.get(url, timeout=timeout)
            if r.status_code == 200:
                return r
            last = f"http {r.status_code}"
            # no point retrying a file that isn't there
            if r.status_code in (400, 403, 404):
                break
        except requests.RequestException as e:
            last = type(e).__name__
        time.sleep(wait * 2 ** i)
    raise RuntimeError(f"could not fetch {url}: {last}")
