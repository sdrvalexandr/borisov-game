# Выкладка

Игра раздаётся статикой и стоит **рядом** с уже работающим приложением Sitrep Mesh. Его контейнеры и порты не менять.

| Что | Где |
| --- | --- |
| Игра | http://194.61.9.248:8080/ |
| Sitrep Mesh (веб) | http://194.61.9.248/ (порт 80, контейнер `sitrep-mesh-web`) |
| Sitrep Mesh (API) | порт 8081, контейнер `sitrep-mesh-api` |
| Файлы игры | `/opt/borisov-game/html` |
| API и статика | systemd-сервис `borisov-game`, `python3 /opt/borisov-game/server/app.py`, порт 8080 |
| База рекордов | `/opt/borisov-game/data/scores.db` |
| Код сервера | `/opt/borisov-game/server/app.py` |

На сервере нет Node и плагина `docker compose`. Игру раздаёт Python из стандартной библиотеки, SQLite тоже из стандартной библиотеки. SSH: `root@194.61.9.248`. Пароль в репозиторий не класть, он лежит в локальной заметке `timeweb.md`. Локально для разработки по-прежнему используется `npm run server` (`python3 server/app.py`). Комнаты эстафеты хранятся в памяти до перезапуска или четырёх часов бездействия.

## Обновить уже выложенную игру

Сборка на своей машине. На macOS `COPYFILE_DISABLE=1` нужен, чтобы в архив не попали служебные файлы `._*`.

```bash
npm ci
npm run build
COPYFILE_DISABLE=1 tar -C dist -czf /tmp/borisov-game-dist.tgz .
scp /tmp/borisov-game-dist.tgz root@194.61.9.248:/tmp/borisov-game-dist.tgz
```

На сервере заменить статику и, если менялся API, `server/app.py`. Базу `/opt/borisov-game/data` не удалять. После замены Python-файла перезапустить сервис: `systemctl restart borisov-game`.

```bash
rm -rf /opt/borisov-game/html/*
tar -xzf /tmp/borisov-game-dist.tgz -C /opt/borisov-game/html
curl -sI http://127.0.0.1:8080/ | head
curl -s http://127.0.0.1:8080/api/leaderboard
```

Снаружи страница должна отвечать `200` на http://194.61.9.248:8080/, а http://194.61.9.248/ по-прежнему должен отдавать редирект Sitrep Mesh на `/Identity/Login`.

## Поднять сервис заново

Каталоги `html`, `server` и `data` должны уже лежать в `/opt/borisov-game`. Юнит `/etc/systemd/system/borisov-game.service`:

```ini
[Unit]
Description=Borisov game
After=network.target

[Service]
Environment=PORT=8080
Environment=STATIC_DIR=/opt/borisov-game/html
Environment=DB_PATH=/opt/borisov-game/data/scores.db
ExecStart=/usr/bin/python3 /opt/borisov-game/server/app.py
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now borisov-game
```

Порт 8080 выбран потому, что 80 и 8081 уже заняты Sitrep Mesh. Другой порт или путь затронет текущее приложение.
