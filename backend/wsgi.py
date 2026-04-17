import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from waitress import serve
from app import app

if __name__ == "__main__":
    port = int(os.getenv('PORT', 5000))
    print(f"Server starting on port {port}...")
    serve(app, host='0.0.0.0', port=port)
