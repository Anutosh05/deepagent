"""Debug this file directly in PyCharm Community. One process preserves breakpoints."""
import uvicorn
from backend.api.app import create_app
from backend.server_config import HOST, PORT, hosting_ipv4_addresses

def main():
    # Break here to inspect application construction.
    app = create_app()
    print(f"Local dashboard: http://127.0.0.1:{PORT}", flush=True)
    for address in hosting_ipv4_addresses():
        print(f"Hosting PC address: http://{address}:{PORT}", flush=True)
    uvicorn.run(app, host=HOST, port=PORT, reload=False, workers=1)

if __name__ == "__main__":
    main()
