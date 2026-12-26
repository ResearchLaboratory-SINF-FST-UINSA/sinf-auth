sudo systemctl restart sinf-auth-backend sinf-auth-frontend
### Stag Systemd
```bash
sudo nano /etc/systemd/system/sinf-auth-backend.service
sudo cat /etc/systemd/system/sinf-auth-backend.service
```

```toml
[Unit]
Description=SINF Auth Backend (Uvicorn)
After=network.target

[Service]
User=sinf10
Group=sinf10
WorkingDirectory=/home/sinf10/deploy/prod/sinf-auth/backend
ExecStart=/home/sinf10/deploy/prod/sinf-auth/backend/venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
Restart=always
RestartSec=5
Environment="PATH=/home/sinf10/deploy/prod/sinf-auth/backend/venv/bin"

[Install]
WantedBy=multi-user.target
```

```bash
sudo nano /etc/systemd/system/sinf-auth-frontend.service
sudo cat /etc/systemd/system/sinf-auth-frontend.service
```

```toml
[Unit]
Description=SINF Auth Frontend
After=network.target

[Service]
User=sinf10
Group=sinf10
WorkingDirectory=/home/sinf10/deploy/prod/sinf-auth/frontend
ExecStart=/usr/bin/npx vite --host 0.0.0.0 --port 3008
Restart=always
RestartSec=5
Environment=NODE_ENV=development

[Install]
WantedBy=multi-user.target
```


### Prod Systemd
```bash
sudo nano /etc/systemd/system/sinf-auth-backend.service
sudo cat /etc/systemd/system/sinf-auth-backend.service
```

```toml
[Unit]
Description=SINF Auth Backend (Uvicorn)
After=network.target

[Service]
User=sinf10
Group=sinf10
WorkingDirectory=/home/sinf10/deploy/prod/sinf-auth/backend
ExecStart=/home/sinf10/deploy/prod/sinf-auth/backend/venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8001
Restart=always
RestartSec=5
Environment="PATH=/home/sinf10/deploy/prod/sinf-auth/backend/venv/bin"

[Install]
WantedBy=multi-user.target
```

```bash
sudo nano /etc/systemd/system/sinf-auth-frontend.service
sudo cat /etc/systemd/system/sinf-auth-frontend.service
```

```toml
[Unit]
Description=SINF Auth Frontend
After=network.target

[Service]
User=sinf10
Group=sinf10
WorkingDirectory=/home/sinf10/deploy/prod/sinf-auth/frontend
ExecStart=/usr/bin/npx vite preview --host 0.0.0.0 --port 3008
Restart=always
RestartSec=5
Environment=NODE_ENV=development

[Install]
WantedBy=multi-user.target
```




Untuk mematikan (stop) service `sinf-auth-backend` dan `sinf-auth-frontend` yang sedang berjalan, ganti kata `restart` menjadi `stop`:

```bash
sudo systemctl stop sinf-auth-backend sinf-auth-frontend

```

### Perintah Tambahan (Opsional)

* **Mencegah service nyala otomatis saat server reboot:**
```bash
sudo systemctl disable sinf-auth-backend sinf-auth-frontend

```


* **Mematikan sekaligus menonaktifkan auto-start dalam satu perintah:**
```bash
sudo systemctl disable --now sinf-auth-backend sinf-auth-frontend

```


* **Memastikan statusnya sudah mati (`inactive`):**
```bash
sudo systemctl status sinf-auth-backend sinf-auth-frontend
sudo systemctl start sinf-auth-backend sinf-auth-frontend
```