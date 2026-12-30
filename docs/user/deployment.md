# Run the web app on a server

Run Reframe on a NAS or a home server, and use it from a browser on your other computers. The videos
stay on the server, and the server does the work.

| Way | Choose it when |
|-----|----------------|
| [Docker](#docker), with the published image | Almost always. |
| [Bare metal](#bare-metal), directly on the computer | You do not want to use Docker. |

The published image is `ghcr.io/peterkelemen2/reframe`, for `linux/amd64` and `linux/arm64`. You can
also [build the image yourself](#build-the-image-yourself). The image does not contain FFmpeg: you
get it once, after the first start. The licence texts of the software in the image are in
`/opt/reframe/notices/`.

The web app sees only the files on the server. You cannot upload a file or drop a file on the page.

## Docker

### The folders

| Folder in the container | What it holds | Access |
|-------------------------|---------------|--------|
| `/config` | Your settings, your presets and the password (only as a hash) | Read and write |
| `/data` | The queue, the logs, the cache and the downloaded FFmpeg | Read and write |
| `/media` | Your videos | Read only (`:ro`) |
| `/output` | The encoded files | Write |

Mount a folder of the host at all four. The data in a folder that you do not mount is lost with the
container.

### Start Reframe

This set-up is for an Intel or AMD GPU, or for no GPU. For an NVIDIA card, see
[The published image on an NVIDIA host](#the-published-image-on-an-nvidia-host).

1. Make the host folders, and give them to the user that must own the files.

   ```sh
   sudo mkdir -p /srv/reframe/config /srv/reframe/data /srv/encoded
   sudo chown "$(id -u):$(id -g)" /srv/reframe/config /srv/reframe/data /srv/encoded
   ```

   Docker makes a missing folder as `root`. The server cannot write to an output folder of `root`,
   and each job fails.

2. Save this file as `compose.yml` in a folder of its own.

   ```yaml
   services:
     reframe:
       image: ghcr.io/peterkelemen2/reframe:latest
       container_name: reframe
       restart: unless-stopped
       stop_grace_period: 30s
       ports:
         - "8765:8765"
       environment:
         PUID: "1000"
         PGID: "1000"
         TZ: Etc/UTC
       volumes:
         - /srv/reframe/config:/config
         - /srv/reframe/data:/data
         - /srv/media:/media:ro
         - /srv/encoded:/output
       devices:
         - /dev/dri:/dev/dri
   ```

3. Change the four host paths to your folders. If you use other folders than in step 1, make them in
   the same way. Your user must be able to read the media folder.
4. Set `PUID` and `PGID` to the numbers that `id -u` and `id -g` show for your user, and `TZ` to
   your time zone.
5. If the host has no Intel or AMD GPU, or is `linux/arm64`, delete the two `devices` lines.
6. Start the server from the folder of `compose.yml`.

   ```sh
   docker compose up -d
   ```

7. Set the password. The command asks for it two times.

   ```sh
   docker compose exec -it reframe reframe-server --set-password
   ```

8. Open `http://<host>:8765/` in a browser, where `<host>` is the address of the server, and sign
   in.
9. Get FFmpeg: the first-run screen offers the download. You can also use **Install from file**
   with an archive that is in `/media`.

To let the server download FFmpeg at start, set `REFRAME_FFMPEG_BUILD: default` in the compose file.
With an NVIDIA driver 570 to 609, use `compat`. See [Getting FFmpeg](ffmpeg.md#docker) for the other
ways.

Docker opens the port `8765` on every network of the host, even through a host firewall such as
ufw. To limit this, publish the port on one address. Use `192.168.1.10:8765:8765` for one LAN
address, or `127.0.0.1:8765:8765` for a [reverse proxy](#reverse-proxy-in-docker) on the host.

### What the user and group do

The server runs as `PUID:PGID`. At start, it gives `/config` and `/data` to that user. It does not
change `/media` and `/output`: that user must be able to read `/media` and write to `/output`.

If you set `user:` in the compose file (or `docker run --user`), the server changes no owner.
`/config` and `/data` must then be writable by that user. If `/data` is not writable, the server
starts and Docker shows it as healthy, but it saves no job.

### Output folders

In the standard set-up, `/media` is read only. A job that writes into the folder of its source then
says that the file "would be saved outside the output folders of this server". Click
**Save outputs in /output** to correct the job. To set the folder for new jobs, see
[Output file and name](output-and-naming.md).

### Stop, logs and commands

`docker compose stop` stops a running encode and removes its partial file. The job shows as
interrupted at the next start. `docker compose logs reframe` shows the server's messages. The
`reframe` [command line](command-line.md) works in the container too:

```sh
docker compose exec reframe reframe tools status
```

The server answers `GET /api/health` without a password, and Docker calls it every 30 seconds.

## GPU

After the start, **Settings → Encoders** shows which encoders work.

### Intel and AMD

The `linux/amd64` image has the drivers for Intel (VAAPI and QSV) and AMD (VAAPI). Give the
container the device `/dev/dri`, as in the compose file above. The server adds its user to the
groups that own the GPU devices. If you start the container with `--user`, add the group yourself:

```sh
--group-add $(getent group render | cut -d: -f3)
```

### NVIDIA

Install the NVIDIA Container Toolkit on the host. It gives the container the driver of the host.
Then use the set-up in
[The published image on an NVIDIA host](#the-published-image-on-an-nvidia-host). With `docker run`,
use `--gpus all` or `--device nvidia.com/gpu=all`.

The FFmpeg build must fit the host's NVIDIA driver. `nvidia-smi` shows the driver version.

| Host driver | Build | NVIDIA encoders (NVENC) |
|-------------|-------|-------------------------|
| 610 or newer | `default` | They work. |
| 570 to 609, for example 580, the last series for the GeForce 10 series | `compat` | They work. With `default`, they are not available: "NVIDIA driver too old: NVENC needs driver 610.00 or newer". |
| Older than 570 | None | Update the driver, install [an older FFmpeg release](ffmpeg.md#install-another-ffmpeg-release), or mount your own FFmpeg. |

Set `REFRAME_FFMPEG_BUILD` before the first start. To change the build later, install the other
build in **Settings → Tools** (see [Which build to choose](ffmpeg.md#which-build-to-choose)), or
with a command:

```sh
docker compose exec reframe reframe tools fetch --build compat
```

After the command, click **Check again** in **Settings → Tools**, or restart the container.

The console of the server does not report driver problems. **Settings → Encoders** shows them, and
`docker compose exec reframe reframe encoders` prints them with a `hint:` line.

### No GPU and ARM

The software encoders (x264, x265, SVT-AV1) work without a GPU. The `linux/arm64` image has only the
software encoders. Delete the `devices` lines in both cases.

### Tested hardware

| Host | What was tested |
|------|-----------------|
| AMD, VAAPI | Radeon RX 7600 |
| Intel, VAAPI and QSV | UHD 620 (Kaby Lake). Tiger Lake and newer are not tested. |
| NVIDIA, NVENC | GeForce GTX 1050 Ti with driver 580 and the `compat` build: H.264 (8-bit) and HEVC (8-bit and 10-bit, HDR10 kept). This card has no AV1 encoder. GeForce RTX 4060 with driver 620 and both builds, on Linux without Docker: H.264 (8-bit), HEVC (8-bit and 10-bit, HDR10 kept) and AV1 (8-bit and 10-bit, HDR10 kept; [little tested](video.md#all-encoders)). |

## The published image on an NVIDIA host

This set-up reads and writes one folder, for example `/mnt` with all your drives in it. An encode
goes into the folder of its source, and **Edit in place** can change your files. Use the file
[compose.nvidia.yml](https://github.com/PeterKelemen2/reframe/blob/main/docker/compose.nvidia.yml).

1. Install the NVIDIA driver and the NVIDIA Container Toolkit on the host.
2. Save the file as `compose.yml` in a folder of its own.
3. Set `PUID` and `PGID` to a user that can write on every drive.
4. Set `REFRAME_FFMPEG_BUILD` to fit your driver (see the table in [NVIDIA](#nvidia)).
5. Make the two folders for the settings and the data.

   ```sh
   mkdir -p config data
   ```

6. For a folder other than `/mnt`, write a line such as `MEDIA_DIR=/srv/disks` into a file with the
   name `.env`, next to `compose.yml`.
7. Start the server.

   ```sh
   docker compose up -d
   ```

8. Set the password.

   ```sh
   docker compose exec -it reframe reframe-server --set-password
   ```

9. Open `http://<host>:8765/` in a browser and sign in. The server downloads FFmpeg by itself at its
   first start. `docker compose logs reframe` shows the progress.

Run `docker compose` commands from the folder of the file. Elsewhere, Docker says `no configuration
file provided`. `docker exec -it reframe reframe-server --set-password` works from any folder.

To keep the four folders of [Start Reframe](#start-reframe) on an NVIDIA host, use the file from
there. Delete its two `devices` lines and add these lines to the `reframe` service:

```yaml
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu, video, compute, utility]
```

The set-up with one folder differs from the standard one:

- The folder is read and written. It is `/media` in the container, and it is also the output
  folder (`REFRAME_OUTPUT_ROOTS: '["/media"]'`). There is no `/output`. The server refuses to write
  outside its output folders. The file browser shows `/media` two times, as a media folder and as an
  output folder.
- Drives that are mounted later appear too, for example when Docker starts before a drive is mounted
  at boot. The `bind:` lines with `rslave` do this. Docker refuses them if the mount of the folder
  is private. `findmnt -o TARGET,PROPAGATION /mnt` shows `shared` on a systemd host. If it does not,
  delete the `bind:` lines and restart the container after you mount the drives.
- The server changes the owner of `/config` and `/data` only. For NTFS and exFAT drives, set the
  owner with the mount options (`uid=1000,gid=1000` in `/etc/fstab`).

## The password

To set or change the password, run this on the server. You cannot change it in the web app.

```sh
docker compose exec -it reframe reframe-server --set-password
```

On bare metal, run `reframe-server --set-password`. A script can send the password as the first
line of the input:

```sh
printf '%s\n' "$PASSWORD" | docker compose exec -T reframe reframe-server --set-password
```

- The password needs 8 characters or more.
- A running server uses the new password at once. Browsers and phones that are signed in stay
  signed in until you restart the server.
- A login lasts 30 days. A restart of the server does not sign anyone out, unless the password
  changed.
- After 5 wrong passwords in one minute from one address, the server makes that address wait.
- With a password, sign out with the **Sign out** button (an arrow icon).

To use a token instead of a password, set `REFRAME_AUTH=token`, and `REFRAME_TOKEN` to a secret of
your own. The sign-in screen then asks for the **Access token**. The server does not print the
token. Without `REFRAME_TOKEN`, the token is new at each start.

### A lost phone

A phone that is signed in can use your server. To sign it out:

1. Set a new password.

   ```sh
   docker compose exec -it reframe reframe-server --set-password
   ```

2. Restart the server. This stops a running encode.

   ```sh
   docker compose restart
   ```

On bare metal, run `reframe-server --set-password`, then restart the server
(`systemctl --user restart reframe` for the service). Every browser and phone must then sign in
with the new password.

With a token sign-in, change `REFRAME_TOKEN` and start the server again with it.

## Settings by environment variables

| Variable | What it sets | In the image |
|----------|--------------|--------------|
| `REFRAME_HOST`, `REFRAME_PORT` | The address and port of the server | `0.0.0.0`, `8765` |
| `REFRAME_AUTH` | `password`, `token` or `none`. `none` works only when the server listens on the local computer only. | `password` |
| `REFRAME_TOKEN` | The access token for `token` | Not set |
| `REFRAME_MEDIA_ROOTS` | The folders that the web app can read | `["/media"]` |
| `REFRAME_OUTPUT_ROOTS` | The folders that the web app can write to | `["/output"]` |
| `REFRAME_ALLOWED_HOSTS` | The [host names](#host-names) that the server accepts | Not set |
| `REFRAME_PUSH_HOSTS` | More [push services](#push-services) for notifications on phones | Not set |
| `REFRAME_CONFIG_DIR`, `REFRAME_DATA_DIR`, `REFRAME_CACHE_DIR` | Where Reframe keeps its files | `/config`, `/data`, `/data/cache` |
| `REFRAME_STATIC_DIR` | The folder of the web page | `/opt/reframe/frontend` |
| `REFRAME_FFMPEG`, `REFRAME_FFPROBE` | Your own FFmpeg | Not set |
| `REFRAME_FFMPEG_BUILD` | `default` or `compat`: download this build at start if there is no FFmpeg | Not set |
| `REFRAME_CONTAINER` | `1`: the server runs in a container | `1` |
| `PUID`, `PGID` | The user and group of the server (Docker) | `1000` |
| `FORWARDED_ALLOW_IPS` | The address of a trusted [reverse proxy](#reverse-proxy) | `127.0.0.1,::1` |

Write a list in JSON form, for example `REFRAME_MEDIA_ROOTS='["/media", "/mnt/archive"]'`. Mount
each extra folder too.

To use another port on the host, change only the published port, for example `9000:8765`. To change
the port in the container, set `REFRAME_PORT`. Do not add `--port` to the command, because Docker
then shows the container as unhealthy.

In a container, the web app offers no **Sleep** and no **Shut down** under **When done**. Set
`REFRAME_CONTAINER=1` in a container that you make yourself.

## Host names

By default, the server accepts an IP address in the address bar of the browser, such as
`http://192.168.1.10:8765/`, but not a host name such as `nas.local`, as a protection against
attacks from other websites. On bare metal, it also accepts the name of the computer. To use a name,
or a reverse proxy, list every name and address that you use:

```yaml
REFRAME_ALLOWED_HOSTS: '["nas.local", "192.168.1.10"]'
```

The list replaces the default. The names of the local computer, such as `localhost`, always work. A
name that is not in the list gets the error "The Host header names a host this server does not
serve".

## Push services

The server sends notifications to phones only through `https://fcm.googleapis.com` (Google) and
`https://ntfy.sh`. To use another push service, such as your own ntfy server, add its address:

```yaml
REFRAME_PUSH_HOSTS: '["https://ntfy.example.com", "http://192.168.1.10:8080"]'
```

- Write the address without a path, and with the port if it is not the usual one (443, or 80 for
  `http://`).
- Without `http://`, the server uses HTTPS and needs a certificate that the server's system trusts.
- A phone on a service that you take out of the list gets no more notifications.

## Your own FFmpeg in Docker

Mount your build and set `REFRAME_FFMPEG`. Reframe finds `ffprobe` next to it. If yours is
elsewhere, also set `REFRAME_FFPROBE`.

```sh
docker run … -v /opt/my-ffmpeg:/opt/custom-ffmpeg:ro \
    -e REFRAME_FFMPEG=/opt/custom-ffmpeg/bin/ffmpeg ghcr.io/peterkelemen2/reframe:latest
```

In a compose file, add the mount under `volumes` and the variable under `environment`.
`reframe tools status` then shows the origin `env`. If your build is missing or broken, Reframe
reports it and does not use the downloaded build instead.

## Rootless Docker and Podman

Here the `root` of the container is your own user on the host. Set `PUID=0` and `PGID=0`. The server
then keeps that user, and the files on the host belong to you.

Do not do this with normal (rootful) Docker. There, `PUID=0` runs the server as the `root` of the
host, and the server logs a warning.

## Update to a new version

1. Get the new image.

   ```sh
   docker compose pull
   ```

2. Start the new container.

   ```sh
   docker compose up -d
   ```

Your settings, queue and logins stay in `/config` and `/data`. The restart stops a running encode,
so update when the queue is idle.

The tag `latest` follows the releases. A version number as the tag keeps that version. A new version
can expect a newer FFmpeg build. See [After an app update](ffmpeg.md#after-an-app-update).

## Build the image yourself

You need the source code of Reframe, Docker, uv and Node.js. Run the commands in the top folder of
the source code.

1. Write the licence notices for your platform, then build the image. On an ARM64 host, use
   `docker-linux-arm64`.

   ```sh
   (cd frontend && npm ci)
   uv run --python 3.14.8 --with pip-licenses==5.5.5 python scripts/third-party-notices.py \
       --platform docker-linux-x64 --out docker/notices/THIRD_PARTY_NOTICES
   docker build -f docker/Dockerfile -t reframe:local .
   ```

2. Copy `docker/compose.example.yml` to `docker/compose.yml`.
3. Change the four host paths and `PUID` and `PGID`, and make the folders, as in [Start
   Reframe](#start-reframe).
4. If the host has no Intel or AMD GPU, delete the `devices` lines of the `reframe` service.
5. Start the server and set the password. On an NVIDIA host, use the service name `reframe-nvidia`:
   `up -d reframe-nvidia`, then `exec -it reframe-nvidia …`.

   ```sh
   docker compose -f docker/compose.yml up -d
   docker compose -f docker/compose.yml exec -it reframe reframe-server --set-password
   ```

Without the notices, or with the notices of the other platform, the build stops and says so. `docker
compose -f docker/compose.example.yml build` can replace the `docker build` line. You do not need
buildx: the classic builder builds for the architecture of the host. With buildx, `--platform
linux/arm64` builds the ARM64 image. Build one platform at a time, each with its own notices.

With this file on an NVIDIA host, name the service `reframe-nvidia` in every command, for example
`stop reframe-nvidia` and `logs reframe-nvidia`. A command without a service name skips it: `docker
compose stop` does not stop it, and `down` needs `--profile nvidia`.

## Bare metal

The server runs directly on the computer, without Docker.

### Install

You need the source code of Reframe, uv and Node.js. The packages are not on PyPI yet.

1. In the top folder of the source code, install the two programs `reframe` and `reframe-server`.

   ```sh
   uv tool install './packages/reframe[cli]' --with ./packages/reframe-server \
       --with-executables-from reframe-server
   ```

2. Get FFmpeg.

   ```sh
   reframe tools fetch
   ```

   Use `--build compat` for an older NVIDIA driver. Use `--file ARCHIVE` for an archive that you
   downloaded on another computer.

3. Build the web page and copy it to a folder that the server can read.

   ```sh
   cd frontend && npm ci && npm run build:web
   rm -rf ~/.local/share/reframe-web && cp -r dist ~/.local/share/reframe-web
   ```

   Remove the old folder first, as the second command does. If the folder exists, `cp -r` copies
   into a subfolder, and the server keeps the old page.

The FFmpeg build goes into `~/.local/share/reframe/tools/builds`. `reframe tools status` shows what
Reframe uses.

For VAAPI and QSV:

- Install the VAAPI driver of your distribution and add your user to the `render` group.
  `reframe encoders` says if the libva of your distribution is too old for the build.
- QSV also needs the Intel QSV runtime. For GPUs before Tiger Lake, install the Media SDK runtime
  (`intel-media-sdk` on Arch, `libmfx1` on Debian 12). For Tiger Lake and newer, install the oneVPL
  GPU runtime (`vpl-gpu-rt` on Arch, `libmfx-gen1.2` on Debian). Without it, the QSV encoders show
  "No Intel QSV device or runtime". VAAPI still works.

### Set the password

```sh
reframe-server --set-password
```

The password goes into `~/.config/reframe/auth.json`.

### Run it as a service

This set-up uses a systemd user unit on Linux. On Windows, run `reframe-server` from a terminal:
there is no Windows service yet.

1. Save this file as `~/.config/systemd/user/reframe.service`.

   ```ini
   [Unit]
   Description=Reframe web server

   [Service]
   Type=exec
   ExecStart=%h/.local/bin/reframe-server \
       --host 0.0.0.0 --port 8765 --auth password \
       --media-root /srv/media --output-root /srv/encoded
   Environment=REFRAME_STATIC_DIR=%h/.local/share/reframe-web
   # Exit code 2 is a configuration error: restarting does not help.
   Restart=on-failure
   RestartPreventExitStatus=2
   TimeoutStopSec=30

   [Install]
   WantedBy=default.target
   ```

2. Change `/srv/media` to the folder of your videos and `/srv/encoded` to the folder for the output.
3. Start the service.

   ```sh
   systemctl --user daemon-reload
   systemctl --user enable --now reframe.service
   ```

4. Keep the service running when you are not logged in.

   ```sh
   loginctl enable-linger "$USER"
   ```

`journalctl --user -u reframe -f` shows the server's messages. You can give `--media-root` and
`--output-root` more than once. Without `--media-root`, the web app can read no folder. A stop ends
a running encode and removes its partial file.

For a reverse proxy on the same computer, use `--host 127.0.0.1` and keep `--auth password`. With
`--host 0.0.0.0`, the server also accepts the name of this computer (`nas`, `nas.local`) without
`REFRAME_ALLOWED_HOSTS`. The `reframe` command of the same user finds the running server by itself.

## Reverse proxy

Use a reverse proxy to add HTTPS. Below are [nginx](#nginx), [Traefik](#traefik) and
[Caddy](#caddy), with Reframe on the computer itself or [in Docker](#reverse-proxy-in-docker). With
any proxy:

- Reframe has the root of a host name. `https://reframe.example.org/` works. A path such as
  `/reframe/` does not.
- The host name is allowed. Add it to `REFRAME_ALLOWED_HOSTS`, and make the proxy send the `Host` of
  the browser. Otherwise every request gets the error "The Host header names a host this server does
  not serve". On bare metal, add the line
  `Environment='REFRAME_ALLOWED_HOSTS=["reframe.example.org"]'` under `[Service]` in the service
  file. Then run `systemctl --user daemon-reload` and `systemctl --user restart reframe`.
- The proxy passes the WebSocket at `/api/events`, which carries the live progress, with an idle
  timeout longer than 15 seconds.
- Requests up to 64 MB pass, also over a slow link. Subtitle files and large sets of jobs are big.
- Answers may take a while: a preview of a 4K video can take some seconds.
- The server trusts only the proxy. The server limits wrong passwords for each client address, and
  it marks the login cookie as secure only over HTTPS. It reads the real address and HTTPS from the
  proxy (`X-Forwarded-For` and `X-Forwarded-Proto`) only for the addresses in `FORWARDED_ALLOW_IPS`.

If the server does not trust the proxy, all users share one limit: 5 wrong passwords in one minute,
from anyone, make everyone wait. The login cookie is also not marked as secure. If the server trusts
an address that a client can connect from, that client can fake its address and pass the limit. It
can also get a secure cookie over plain HTTP.

With the proxy on the same computer and no Docker, the default is correct. For a proxy on another
computer, set `FORWARDED_ALLOW_IPS` to its address.

The nginx and Traefik examples use HTTPS. Over HTTP, the password and everything else cross the
network unencrypted.
They read the certificate and key from `certs/reframe.crt` and `certs/reframe.key`. To make a
self-signed pair, which browsers warn about:

```sh
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 825 -keyout certs/reframe.key \
    -out certs/reframe.crt -subj /CN=reframe.example.org \
    -addext subjectAltName=DNS:reframe.example.org,IP:192.168.1.10
```

### nginx

On the computer itself, save this as `/etc/nginx/conf.d/reframe.conf`, with the certificate folder
as `/etc/nginx/certs`:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl;
    server_name reframe.example.org;
    ssl_certificate /etc/nginx/certs/reframe.crt;
    ssl_certificate_key /etc/nginx/certs/reframe.key;

    client_max_body_size 64m;

    location / {
        proxy_pass http://127.0.0.1:8765;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

For HTTP, use `listen 80;` and delete the two `ssl_certificate` lines.

### Traefik

On the computer itself, save these two files in `/etc/traefik`, with the certificate folder as
`/etc/traefik/certs`. Start Traefik with `traefik --configFile=/etc/traefik/traefik.yml`.

`traefik.yml`:

```yaml
entryPoints:
  web:
    address: ":443"
    transport:
      respondingTimeouts:
        # The default, 60s, cuts off a large upload over a slow link.
        readTimeout: 600s
providers:
  file:
    filename: /etc/traefik/reframe.yml
```

`reframe.yml`:

```yaml
http:
  routers:
    reframe:
      rule: Host(`reframe.example.org`)
      service: reframe
      tls: {}
  services:
    reframe:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:8765
tls:
  stores:
    default:
      defaultCertificate:
        certFile: /etc/traefik/certs/reframe.crt
        keyFile: /etc/traefik/certs/reframe.key
```

For HTTP, use `address: ":80"` and delete `tls: {}` and everything from the line `tls:` on. To open
Reframe by IP address too, extend the rule: ``Host(`reframe.example.org`) || Host(`192.168.1.10`)``.

Traefik needs no line for the WebSocket, the `Host`, the forwarded headers or large requests.

### Caddy

Caddy passes the WebSocket and `Host` without extra lines. It gets the certificate for a public name
by itself:

```caddy
reframe.example.org {
    request_body {
        max_size 64MiB
    }
    reverse_proxy 127.0.0.1:8765
}
```

### Reverse proxy in Docker

In a container, the proxy does not connect from `127.0.0.1`, so the server trusts no proxy until you
set `FORWARDED_ALLOW_IPS`. Set it to the one address that the proxy connects from. Keep every other
client away from the port of the server. Do not trust a range such as `172.16.0.0/12`, because every
computer and container in the range can then fake its address.

For a proxy container, save this as `compose.override.yml`, next to the `compose.yml` of [Start
Reframe](#start-reframe) or of `compose.nvidia.yml`. Docker Compose 2.24.4 or newer merges the two.
(With the file of [Build the image yourself](#build-the-image-yourself), add `-f
docker/compose.override.yml` to your commands, and on an NVIDIA host write `reframe-nvidia` for
`reframe`.)

```yaml
services:
  reframe:
    # Only the proxy publishes a port.
    ports: !reset []
    environment:
      FORWARDED_ALLOW_IPS: "172.30.87.10"
      REFRAME_ALLOWED_HOSTS: '["reframe.example.org"]'

  proxy:
    image: nginx:1.30
    restart: unless-stopped
    ports:
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
      - ./certs:/etc/nginx/certs:ro
    networks:
      default:
        ipv4_address: 172.30.87.10

networks:
  default:
    ipam:
      config:
        - subnet: 172.30.87.0/24
          ip_range: 172.30.87.128/25
          gateway: 172.30.87.1
```

`nginx.conf` is the [nginx](#nginx) file with `proxy_pass http://reframe:8765;`.

For Traefik, give `proxy` this `image` and these `volumes` instead, and in `reframe.yml` use
`url: http://reframe:8765`:

```yaml
    image: traefik:v3.8
    volumes:
      - ./traefik.yml:/etc/traefik/traefik.yml:ro
      - ./reframe.yml:/etc/traefik/reframe.yml:ro
      - ./certs:/etc/traefik/certs:ro
```

For HTTP, publish `"80:80"`.

- The subnet `172.30.87.0/24` is an example. Use one that no other network of the host uses (check
  with `ip route` and `docker network inspect`).
- Keep `gateway`: without it, Docker takes the first address of `ip_range`. `ip_range` keeps other
  containers away from the proxy's address.
- Users that reach the proxy over IPv6, or from the host, share one login limit.

For a proxy installed on the Docker host, with the [nginx](#nginx) or [Traefik](#traefik) files as
they are, use this `compose.override.yml`. It publishes the port on `127.0.0.1` only and trusts the
network's gateway, where connections from the host come from:

```yaml
services:
  reframe:
    ports: !override
      - "127.0.0.1:8765:8765"
    environment:
      FORWARDED_ALLOW_IPS: "172.30.87.1"
      REFRAME_ALLOWED_HOSTS: '["reframe.example.org"]'

networks:
  default:
    ipam:
      config:
        - subnet: 172.30.87.0/24
          gateway: 172.30.87.1
```

Each program on the host can connect from the gateway and fake a client address. Do not publish the
port on another address while you trust the gateway. Connections that Docker forwards, for example
over IPv6, also come from the gateway.
