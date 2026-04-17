# 🛡 GateGuard — Student Gate Access Control System

Production-ready student gate access control with QR code scanning, admin dashboard, and entry logging.

## Project Structure

```
gate-system-deploy/
├── backend/
│   ├── app.py              # Flask API (with admin auth)
│   ├── models.py           # DB schema + seed data
│   ├── wsgi.py             # Waitress production entry point
│   ├── Dockerfile
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── index.html          # Full UI (scanner + admin dashboard)
│   └── script.js           # All frontend logic
├── nginx/
│   └── nginx.conf          # Nginx reverse proxy config
├── docker-compose.yml
├── .env.example            # Root env for docker-compose
├── .gitignore
└── README.md
```

---

## Quick Start (Docker — recommended)

### 1. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set:
- `SECRET_KEY` — run `python -c "import secrets; print(secrets.token_hex(32))"`
- `ADMIN_PASSWORD` — choose a strong password
- `ALLOWED_ORIGINS` — your frontend domain (or `*` for local testing)

### 2. Set the API URL in the frontend

Open `frontend/index.html` and find this line near the bottom:

```js
window.GATE_API_URL = "";
```

**Option A — Nginx proxy (recommended, no CORS issues):**
```js
window.GATE_API_URL = "/api";
```

**Option B — Direct backend URL:**
```js
window.GATE_API_URL = "https://api.yourschool.edu";
```

### 3. Start everything

```bash
docker compose up -d
```

- Frontend → http://localhost
- Backend  → http://localhost:5000
- Health   → http://localhost/health

### 4. View logs

```bash
docker compose logs -f
```

---

## Local Development (no Docker)

### Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # edit .env with your values
python app.py                   # dev server on :5000
```

### Frontend

```bash
cd frontend
python -m http.server 8080
# Open http://localhost:8080
```

---

## Admin Authentication

All `/admin/*` endpoints require a valid session token obtained from `POST /admin/login`.

The frontend handles this automatically — clicking "Admin" shows a login modal if not authenticated. The token is stored in `sessionStorage` and expires after 8 hours.

**Default credentials** (change in `.env` before deploying!):
- Username: `admin`
- Password: `changeme`

---

## API Reference

| Method | Endpoint                        | Auth | Description              |
|--------|---------------------------------|------|--------------------------|
| POST   | `/verify`                       | No   | Verify a student QR scan |
| GET    | `/health`                       | No   | Health check             |
| POST   | `/admin/login`                  | No   | Get session token        |
| POST   | `/admin/logout`                 | Yes  | Invalidate token         |
| GET    | `/admin/stats`                  | Yes  | Dashboard statistics     |
| GET    | `/admin/students`               | Yes  | List all students        |
| POST   | `/admin/students`               | Yes  | Add a student            |
| PUT    | `/admin/students/<id>`          | Yes  | Update a student         |
| DELETE | `/admin/students/<id>`          | Yes  | Delete a student         |
| GET    | `/admin/logs`                   | Yes  | Entry logs (filterable)  |

Authenticated requests must include the header:
```
X-Admin-Token: <token from /admin/login>
```

---

## Production Checklist

- [ ] Changed `SECRET_KEY` in `.env`
- [ ] Changed `ADMIN_PASSWORD` in `.env`
- [ ] Set `ALLOWED_ORIGINS` to your domain (not `*`)
- [ ] Set `window.GATE_API_URL` in `frontend/index.html`
- [ ] Added HTTPS (via Nginx + Certbot or a reverse proxy)
- [ ] Uncommented HSTS header in `nginx/nginx.conf`
- [ ] Confirmed `.env` is in `.gitignore` (never committed)
- [ ] Backed up `database.db` / mapped `/data` volume
