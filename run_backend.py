"""Debug this file directly in PyCharm Community. One process preserves breakpoints."""
import uvicorn
from backend.api.app import create_app

def main():
    # Break here to inspect application construction.
    app = create_app()
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False, workers=1)

if __name__ == "__main__":
    main()
