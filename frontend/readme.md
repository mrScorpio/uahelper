# Сборка и запуск фронтенда на Windows

## Требования

- Windows 10 или новее.
- Node.js 20 LTS или новее. Установщик доступен на [nodejs.org](https://nodejs.org/).
- Запущенный Go backend.

После установки Node.js откройте новое окно PowerShell или `cmd.exe` и проверьте версии:

```powershell
node --version
npm --version
```

## Сборка production-версии

Перейдите в каталог `frontend` проекта:

```powershell
cd C:\path\to\uahelper\frontend
```

Установите зависимости по lock-файлу:

```powershell
npm ci
```

Укажите адрес Go backend. Значение по умолчанию — `http://localhost:22222`.
Переменная должна быть задана до запуска `npm run build`:

```powershell
$env:API_BACKEND_URL = "http://localhost:22222"
npm run build
```

Сборка создаст каталог `.next`. Для повторной сборки выполните `npm run build` ещё раз после изменения исходников.

## Запуск

В том же окне PowerShell, где задан `API_BACKEND_URL`, запустите production-сервер:

```powershell
npm run start
```

Откройте приложение в браузере по адресу [http://localhost:3000](http://localhost:3000).

Чтобы указать другой порт:

```powershell
$env:PORT = "8080"
npm run start
```

Тогда приложение будет доступно по адресу `http://localhost:8080`.

## Команды для `cmd.exe`

Если используется классическая командная строка Windows, синтаксис переменных отличается:

```bat
cd C:\path\to\uahelper\frontend
npm ci
set API_BACKEND_URL=http://localhost:22222
npm run build
npm run start
```

Для другого порта:

```bat
set PORT=8080
npm run start
```

Переменные, заданные через `set`, действуют только в текущем окне `cmd.exe`.

## Проверка перед запуском

При необходимости отдельно выполните проверку типов:

```powershell
npm run typecheck
```

Если frontend и backend работают на разных компьютерах, укажите сетевой адрес backend, например:

```powershell
$env:API_BACKEND_URL = "http://192.168.1.50:22222"
npm run build
npm run start
```

Убедитесь, что порт backend доступен из Windows и разрешён в брандмауэре. Переменная `API_BACKEND_URL` не должна содержать завершающий `/`.

## Остановка

В окне, где работает `npm run start`, нажмите `Ctrl+C`.

## HTTPS через Apache

Текущий `next start` работает по HTTP. Для HTTPS используйте Apache как reverse proxy:
Apache принимает соединения на портах 80 и 443, а Next.js работает на `localhost:3000`.

### Модули Apache

В файле `C:\Apache24\conf\httpd.conf` раскомментируйте строки:

```apache
LoadModule proxy_module modules/mod_proxy.so
LoadModule proxy_http_module modules/mod_proxy_http.so
LoadModule ssl_module modules/mod_ssl.so
LoadModule rewrite_module modules/mod_rewrite.so
```

Убедитесь, что подключена конфигурация виртуальных хостов:

```apache
Include conf/extra/httpd-vhosts.conf
```

### Виртуальные хосты

В файл `C:\Apache24\conf\extra\httpd-vhosts.conf` добавьте конфигурацию,
заменив `example.com` и пути к сертификатам:

```apache
<VirtualHost *:80>
    ServerName example.com

    RewriteEngine On
    RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
</VirtualHost>

<VirtualHost *:443>
    ServerName example.com

    SSLEngine On
    SSLCertificateFile "C:/Apache24/conf/ssl/example.com.crt"
    SSLCertificateKeyFile "C:/Apache24/conf/ssl/example.com.key"

    ProxyPreserveHost On
    ProxyPass        / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/

    ErrorLog  "logs/example-ssl-error.log"
    CustomLog "logs/example-ssl-access.log" combined
</VirtualHost>
```

Храните сертификат и закрытый ключ вне репозитория, например в `C:\Apache24\conf\ssl\`.
Закрытый ключ должен быть доступен учётной записи, от которой запущена служба Apache.

### Запуск

Запустите Next.js на порту 3000:

```bat
cd C:\path\to\uahelper\frontend
set API_BACKEND_URL=http://localhost:22222
set PORT=3000
npm run start
```

Проверьте конфигурацию Apache и перезапустите его из командной строки,
запущенной от имени администратора:

```bat
httpd.exe -t
httpd.exe -k restart
```

После этого HTTP-запросы на порт 80 будут перенаправляться на HTTPS, а запросы
к порту 443 — передаваться на Next.js. Разрешите порты 80 и 443 в Windows Firewall.
