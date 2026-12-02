# Trutify

## Run locally (Windows)

The app has three services: the React frontend, the Node.js API gateway, and the
Python verification service. The frontend proxies `/api` requests to Node on
port `5000`; Node sends verification requests to Python on port `8000`.

Copy each `.env.example` to `.env` and add a Gemini API key to both backend
`.env` files. Search provider keys in the Python service enable evidence
retrieval; MongoDB is optional for local use, but history will not persist
without a reachable database.

Open three PowerShell terminals from the repository root:

1. Python verification service:

   ```powershell
   cd backend\verification-service
   Copy-Item .env.example .env
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```

2. Node.js API gateway:

   ```powershell
   cd backend\node-backend
   Copy-Item .env.example .env
   npm install
   npm run dev
   ```

3. Frontend:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

Open `http://localhost:5173`. Check the Node gateway at
`http://localhost:5000/api/health` and the Python service at
`http://localhost:8000/health`.