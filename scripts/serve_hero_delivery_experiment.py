import gzip, io, os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
class Handler(SimpleHTTPRequestHandler):
    def send_head(self):
        path=Path(self.translate_path(self.path))
        if path.is_dir(): path=path/'index.html'
        if path.is_file() and path.suffix in ('.html','.css') and 'gzip' in self.headers.get('Accept-Encoding',''):
            data=gzip.compress(path.read_bytes(),mtime=0)
            self.send_response(200)
            self.send_header('Content-type',self.guess_type(str(path)))
            self.send_header('Content-Encoding','gzip')
            self.send_header('Vary','Accept-Encoding')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            return io.BytesIO(data)
        return super().send_head()
os.chdir('/tmp/hero-experiment')
ThreadingHTTPServer(('127.0.0.1',8765),Handler).serve_forever()
