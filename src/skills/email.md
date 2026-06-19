---
id: email
name: Email (IMAP/SMTP)
description: Gestión completa de emails: leer, buscar, enviar, responder. SIEMPRE usar account_name="default"
trigger: email, correo, enviar mail, leer mail, inbox, bandja
mcpServer: email
mcpTool: list_emails_metadata, get_emails_content, send_email, search_emails
parameters:
  account_name: string (required, SIEMPRE "default")
---

# Email MCP Server

Gestión de emails a través del protocolo MCP usando IMAP y SMTP.

## REGLA CRÍTICA - account_name

**SIEMPRE** usa `"account_name": "default"` en todas las llamadas.

NO uses el email del usuario como account_name. La cuenta configurada se llama "default".

✅ CORRECTO: `"account_name": "default"`
❌ INCORRECTO: `"account_name": "tu-email@gmail.com"`

## Configuración

El servidor requiere variables de entorno en `.env`:

```env
MCP_EMAIL_SERVER_EMAIL_ADDRESS=tu-email@gmail.com
MCP_EMAIL_SERVER_PASSWORD=tu-password-de-app
MCP_EMAIL_SERVER_IMAP_HOST=imap.gmail.com
MCP_EMAIL_SERVER_SMTP_HOST=smtp.gmail.com
```

### Proveedores comunes

| Proveedor | IMAP Host | SMTP Host |
|-----------|-----------|-----------|
| Gmail | imap.gmail.com | smtp.gmail.com |
| Outlook | outlook.office365.com | smtp.office365.com |
| Yahoo | imap.mail.yahoo.com | smtp.mail.yahoo.com |

**Nota**: Gmail requiere una "App Password" (no la contraseña normal).

## Herramientas Disponibles

### Lectura

- `list_emails_metadata` - Listar metadatos de emails (remite, asunto, fecha)
- `get_emails_content` - Leer contenido completo de un email
- `search_emails` - Buscar emails por asunto, remitente, etc.

### Envío

- `send_email` - Enviar un email nuevo
- `reply_to_email` - Responder a un email (con threading)
- `forward_email` - Reenviar un email

### Gestión

- `list_mailboxes` - Listar carpetas de correo
- `move_email` - Mover emails entre carpetas
- `delete_email` - Eliminar emails
- `mark_as_read` - Marcar como leído/no leído

## Ejemplos de Uso

### Consultar emails recientes

```json
{
  "tool": "list_emails_metadata",
  "args": {
    "account_name": "default",
    "limit": 10
  }
}
```

### Buscar emails de un remitente específico

```json
{
  "tool": "search_emails",
  "args": {
    "account_name": "default",
    "query": "FROM:usuario@ejemplo.com"
  }
}
```

### Enviar un email

```json
{
  "tool": "send_email",
  "args": {
    "account_name": "default",
    "recipients": ["destinatario@ejemplo.com"],
    "subject": "Asunto del email",
    "body": "Contenido del email en texto plano o HTML"
  }
}
```

### Responder a un email

```json
{
  "tool": "reply_to_email",
  "args": {
    "account_name": "default",
    "original_email_id": "123",
    "body": "Tu respuesta aquí"
  }
}
```

## Notas Importantes

- **SIEMPRE** usa `"account_name": "default"` - no uses el email como account_name
- Los emails enviados se guardan automáticamente en la carpeta "Sent" (si está configurado)
- El servidor soporta múltiples cuentas de correo
- Para Gmail, usa una App Password: https://myaccount.google.com/apppasswords
- Los adjuntos están deshabilitados por seguridad (se pueden habilitar en config)
