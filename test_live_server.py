import base64
import io
import json
import unittest

from fastapi.testclient import TestClient
from PIL import Image
from live_server import make_app, WIDTH, HEIGHT

class FakeEngine:
    def __init__(self): self.calls=0
    def health(self): return {"service":"visualscore-live","engine":"test","mock":True}
    def infer(self,image,prompt,scene):
        self.calls+=1
        assert image.size==(WIDTH,HEIGHT)
        assert prompt=="Aurora"
        assert scene=="A"
        return Image.new("RGB",(WIDTH,HEIGHT),"purple"),12.3

def frame():
    buf=io.BytesIO()
    Image.new("RGB",(320,180),"blue").save(buf,format="JPEG")
    return {"image":"data:image/jpeg;base64,"+base64.b64encode(buf.getvalue()).decode(),
            "prompt":"Aurora","scene":"A"}

class LiveServerTest(unittest.TestCase):
    def setUp(self):
        self.engine=FakeEngine()
        self.client=TestClient(make_app(self.engine,"local-test-token"),base_url="http://127.0.0.1:8790",headers={"Authorization":"Bearer local-test-token"})
    def test_api_and_image_roundtrip(self):
        self.assertTrue(self.client.get("/api/live/health").json()["mock"])
        r=self.client.post("/api/live/frame",json=frame())
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.headers["content-type"],"image/jpeg")
        self.assertEqual(r.headers["x-inference-ms"],"12.3")
        self.assertEqual(Image.open(io.BytesIO(r.content)).size,(WIDTH,HEIGHT))
        self.assertEqual(self.engine.calls,1)
    def test_invalid_payloads_dont_call_model(self):
        self.assertEqual(self.client.post("/api/live/frame",json={}).status_code,422)
        self.assertEqual(self.client.post("/api/live/frame",json={**frame(),"image":"data:image/jpeg;base64,bad"}).status_code,422)
        self.assertEqual(self.client.post("/api/live/frame",content="abc").status_code,415)
        self.assertEqual(self.client.post("/api/live/frame",content=b" "*1_200_001,headers={"Content-Type":"application/json"}).status_code,413)
        self.assertEqual(self.engine.calls,0)
    def test_no_cross_origin_or_secret_files(self):
        self.assertEqual(self.client.post("/api/live/frame",json=frame(),headers={"Origin":"https://evil.example"}).status_code,403)
        self.assertEqual(self.client.get("/api/live/health",headers={"Host":"example.org"}).status_code,403)
        self.assertEqual(self.client.get("/api/live/health",headers={"Authorization":"Bearer wrong"}).status_code,401)
        self.assertEqual(self.client.get("/.env").status_code,404)
        self.assertEqual(self.client.get("/live_server.py").status_code,404)
        self.assertEqual(self.client.get("/").status_code,200)
        self.assertEqual(self.client.get("/src/live.js?v=040").status_code,200)

if __name__=="__main__": unittest.main()
