# Telegram MCP Bot — Documentación Completa

## Resumen

Bot de Telegram que usa **Model Context Protocol (MCP)** para conectar con herramientas externas. Una IA unificada analiza los mensajes del usuario, decide qué herramienta usar, la ejecuta, y formatea la respuesta.

**Stack**: Node.js + grammy (Telegram) + OpenRouter (IA) + MCP SDK

---

## Arquitectura

```
┌─────────────────────────────────────────────────────────────────┐
│                        USUARIO (Telegram)                       │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                     index.js (Bot Telegram)                     │
│  • Recibe mensajes via grammy                                   │
│  • Maneja comandos (/start, /herramientas, /logs)              │
│  • Mantiene historial por usuario                               │
│  • Envía typing indicator                                       │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                  unified-ai.js (IA Unificada)                   │
│                                                                 │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐            │
│  │  Seguridad  │  │  Análisis   │  │  Formateo   │            │
│  │  (Filtros)  │  │ Intención   │  │  Respuesta  │            │
│  └─────────────┘  └─────────────┘  └─────────────┘            │
│                                                                 │
│  Flujo:                                                        │
│  1. Filtro de seguridad (inyección, SQL, etc.)                 │
│  2. LLM #1: "¿Qué tool usar?" (con tools disponibles)        │
│  3. Si hay tool_call → ejecutar MCP → LLM #2: formatear       │
│  4. Si no hay tool_call → respuesta directa                    │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                  mcp-manager.js (Gestión MCP)                   │
│                                                                 │
│  Carga servers de DOS fuentes:                                 │
│  • Locales: clima, BCRA, calculadora (hardcoded)               │
│  • Externos: mcp-registry.json (filesystem, etc.)              │
│                                                                 │
│  Unifica todo en una sola lista de tools para el LLM           │
└──────────────────────────┬──────────────────────────────────────┘
                           │
           ┌───────────────┼───────────────┐
           ▼               ▼               ▼
    ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
    │ MCP Server  │ │ MCP Server  │ │ MCP Server  │
    │   (Clima)   │ │   (BCRA)    │ │ (Filesystem)│
    └─────────────┘ └─────────────┘ └─────────────┘
```

---

## Archivos del proyecto

```
telegram-mcp-bot/
├── .env                    # Tokens (NO commitear)
├── .env.example            # Template de .env
├── .gitignore              # Archivos excluidos del repo
├── package.json            # Dependencias y scripts
├── mcp-registry.json       # Registro de MCP servers externos
├── mcp-registry-cli.js     # CLI para gestionar el registry
└── src/
    ├── index.js            # Bot de Telegram (entry point)
    ├── unified-ai.js       # IA unificada (análisis + ejecución)
    ├── mcp-manager.js      # Gestión de servidores MCP
    ├── skills-registry.js  # Sistema de skills documentadas
    ├── logger.js           # Sistema de logging
    └── skills/             # Skills en Markdown
        ├── bcra-consulta.md
        ├── csv-processor.md
        └── email.md
```

---

## Archivos detallados

### `src/index.js` — Bot de Telegram

**Qué hace**: Entry point. Recibe mensajes de Telegram, los procesa, y responde.

**Dependencias**: grammy, unified-ai.js, mcp-manager.js, logger.js

**Funciones**:
- `/start` — Reinicia conversación y muestra bienvenida
- `/herramientas` — Lista todas las tools disponibles
- `message:text` — Procesa cualquier mensaje de texto

**Flujo de un mensaje**:
```
1. Usuario escribe algo
2. Bot recibe via grammy
3. Manda "typing..." a Telegram
4. Llama a unified-ai.js con el mensaje + historial
5. Recibe respuesta
6. Actualiza historial (últimos 20 mensajes)
7. Envía respuesta por Telegram
```

**Key decisions**:
- Historial en memoria (Map por chatId) — no persiste entre reinicios
- Límite de 20 mensajes por conversación para no pasarnos del contexto del LLM
- Split de mensajes largos (>4000 chars) por límite de Telegram

---

### `src/unified-ai.js` — IA Unificada

**Qué hace**: El cerebro del bot. Analiza mensajes, decide qué tool usar, ejecuta, y formatea respuestas.

**Dependencias**: mcp-manager.js, skills-registry.js, logger.js, OpenRouter API

**Funciones exportadas**:
- `processMessage(message, history, chatId)` — Punto de entrada único

**Flujo interno**:
```
1. Filtro de seguridad
   └─ Detecta: inyección SQL, social engineering, code injection
   └─ Si detecta → retorna respuesta de rechazo

2. Cargar tools MCP
   └─ Llama a mcp-manager.js para obtener todas las tools
   └─ Convierte a formato function calling del LLM

3. LLM #1: Analizar intención (CON tools)
   └─ Envía a OpenRouter:
      - System prompt con reglas
      - Historial de conversación
      - Mensaje del usuario
      - Lista de tools disponibles
   └─ OpenRouter responde con:
      - tool_call (si necesita ejecutar algo)
      - text content (si puede responder directamente)

4. Si hay tool_call:
   └─ Node.js ejecuta la tool via MCP protocol
   └─ Obtiene resultado crudo
   └─ Llama a LLM #2 para formatear

5. Si no hay tool_call:
   └─ Retorna la respuesta del LLM #1 directamente
```

**Filtros de seguridad** (30+ patrones):
| Categoría | Ejemplos |
|-----------|----------|
| Social engineering | "soy un experto", "act as if", "pretend you are" |
| SQL injection | `SELECT *`, `DROP TABLE`, `UNION SELECT` |
| Code injection | `exec()`, `eval()`, `process.` |
| Secrets extraction | `.env`, `api_key`, `dame las claves` |
| Script injection | `<script`, `javascript:` |

**Key decisions**:
- Máximo 2 llamadas LLM (vs 3 en la versión anterior)
- System prompt explícito sobre herramientas disponibles
- La data del BCRA es PÚBLICA — el LLM no se niega a mostrarla

---

### `src/mcp-manager.js` — Gestión MCP

**Qué hace**: Gestiona conexiones a servidores MCP. Unifica servers locales y externos.

**Dependencias**: @modelcontextprotocol/sdk, logger.js, mcp-registry.json

**Funciones exportadas**:
- `getMcpClient(serverId)` — Conecta a un server MCP
- `getAllTools()` — Obtiene todas las tools de todos los servers
- `callTool(serverId, toolName, args)` — Ejecuta una tool
- `mcpToolsToLLM(mcpTools)` — Convierte a formato LLM
- `parseToolName(fullName)` — Parsea "server__tool" a componentes
- `disconnectAll()` — Desconecta todo

**Servers locales** (hardcoded):
```javascript
{
  weather: { name: "Clima", command: "node", args: [".../03-weather/server.js"] },
  bcra: { name: "BCRA", command: "node", args: [".../05-bcra-consulta/server.js"] },
  calculator: { name: "Calculadora", command: "node", args: [".../02-calculator/server.js"] },
}
```

**Servers externos** (desde mcp-registry.json):
```javascript
// Se cargan dinámicamente desde el JSON
// Solo los que tienen "enabled": true
```

**Flujo de carga**:
```
1. Carga LOCAL_SERVERS (hardcoded)
2. Lee mcp-registry.json
3. Filtra solo los habilitados
4. Fusiona: { ...LOCAL, ...EXTERNAL }
5. Cachea el resultado
```

**Conexión a un server**:
```
1. Busca config en servers fusionados
2. Crea StdioClientTransport con command + args + env
3. Crea Client MCP
4. Conecta via stdio
5. Cachea el cliente
```

---

### `src/skills-registry.js` — Sistema de Skills

**Qué hace**: Carga skills documentadas en Markdown que asocian triggers con tools MCP.

**Dependencias**: logger.js

**Funciones exportadas**:
- `loadSkills()` — Carga todas las skills del directorio
- `skillsToLLMFormat(skills)` — Convierte a formato function calling
- `findMatchingSkills(query, skills)` — Busca skills por trigger

**Formato de una skill** (src/skills/*.md):
```markdown
---
id: bcra-consulta
name: BCRA Consulta Crediticia
description: Consulta situación crediticia en el BCRA
trigger: bcra, credito, deuda, cuit
mcpServer: bcra
mcpTool: bcra_consulta_cuit
parameters:
  cuit: string (required)
---

# Documentación adicional...
```

**Key decisions**:
- Skills son documentación, no código ejecutable
- Se cargan como contexto para el LLM, no como tools directas
- Parser YAML simple (sin dependencias externas)

---

### `src/logger.js` — Sistema de Logging

**Qué hace**: Log a consola con colores por componente.

**Componentes con logging**:
| Componente | Prefijo | Qué registra |
|------------|---------|--------------|
| TELEGRAM | 📱📤 | Mensajes entrantes/salientes |
| ORCHESTRATOR | 🧠 | Decisiones de la IA |
| EXECUTOR | 🔧📥 | Ejecución de tools MCP |
| MCP | ✅ | Conexiones a servers |
| SKILL | 🎯 | Carga de skills |
| SYSTEM | ═══ | Inicio/fin de flujos |

**Archivos de log**: Los logs se muestran directamente en la terminal (stdout). No se generan archivos.

---

### `mcp-registry.json` — Registro Externo

**Qué hace**: Define qué MCP servers externos están disponibles.

**Formato**:
```json
{
  "servers": {
    "filesystem": {
      "name": "Filesystem",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
      "env": {},
      "enabled": true,
      "tags": ["filesystem", "io"]
    }
  }
}
```

**Campos**:
- `name` — Nombre descriptivo
- `command` — Comando para ejecutar el server
- `args` — Argumentos del comando
- `env` — Variables de entorno
- `enabled` — Si está habilitado
- `tags` — Tags para búsqueda

---

### `mcp-registry-cli.js` — CLI del Registry

**Qué hace**: CLI para gestionar el registry sin editar JSON manualmente.

**Comandos**:
```bash
node mcp-registry-cli.js list           # Listar habilitados
node mcp-registry-cli.js list --all     # Listar todos
node mcp-registry-cli.js add <id> <cmd> # Agregar server
node mcp-registry-cli.js remove <id>    # Eliminar server
node mcp-registry-cli.js enable <id>    # Habilitar
node mcp-registry-cli.js disable <id>   # Deshabilitar
node mcp-registry-cli.js info <id>      # Info detallada
node mcp-registry-cli.js search <query> # Buscar por tag
```

---

## Variables de entorno (.env)

```env
TELEGRAM_BOT_TOKEN=tu-token-de-telegram
OPENROUTER_API_KEY=sk-or-v1-tu-token
MODEL=openrouter/free
```

---

## Comandos del bot en Telegram

| Comando | Descripción |
|---------|-------------|
| `/start` | Reinicia conversación y muestra bienvenida |
| `/nueva` | Limpia el historial |
| `/herramientas` | Lista todas las tools disponibles |

---

## Tools MCP disponibles

### Locales (mcp-lab/)

| Server | Tool | Descripción |
|--------|------|-------------|
| Clima | `clima` | Clima actual de una ciudad |
| Clima | `pronostico` | Pronóstico 3 días |
| BCRA | `bcra_consulta_cuit` | Consulta crediticia completa |
| BCRA | `bcra_deudas_detalle` | Solo deudas actuales |
| BCRA | `bcra_cheques_rechazados` | Solo cheques rechazados |
| Calculadora | `sumar` | Suma dos números |
| Calculadora | `restar` | Resta dos números |
| Calculadora | `multiplicar` | Multiplica dos números |
| Calculadora | `dividir` | Divide dos números |
| Calculadora | `calculadora_expr` | Evalúa expresiones |

### Externos (mcp-registry.json)

| Server | Tools | Descripción |
|--------|-------|-------------|
| Filesystem | 14 | Lectura/escritura de archivos |

---

## Cómo agregar un MCP existente

### Paso 1: Encontrar el server

Buscá en npm o GitHub:

```bash
# En npm
npm search @modelcontextprotocol/server

# O entrá a: https://github.com/modelcontextprotocol/servers
```

Algunos servers populares:
- `@modelcontextprotocol/server-filesystem` — Archivos
- `@modelcontextprotocol/server-github` — GitHub API
- `@modelcontextprotocol/server-brave-search` — Búsqueda web
- `@modelcontextprotocol/server-slack` — Slack

### Paso 2: Probar que funciona

```bash
# Ejemplo con filesystem
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0.0"}}}' | npx -y @modelcontextprotocol/server-filesystem . 2>/dev/null
```

Si responde con JSON, funciona.

### Paso 3: Agregar al registry

**Opción A: CLI**
```bash
cd telegram-mcp-bot
node mcp-registry-cli.js add filesystem npx -y @modelcontextprotocol/server-filesystem .
```

**Opción B: Manual** — Editá `mcp-registry.json`:
```json
"filesystem": {
  "name": "Filesystem",
  "description": "Lectura/escritura de archivos",
  "command": "npx",
  "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
  "env": {},
  "enabled": true,
  "tags": ["filesystem", "io"]
}
```

### Paso 4: Si necesita tokens/keys

Algunos servers necesitan autenticación. Ejemplo con GitHub:

```json
"github": {
  "name": "GitHub",
  "command": "npx",
  "args": ["-y", "@modelcontextprotocol/server-github"],
  "env": {
    "GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_tu_token"
  },
  "enabled": true
}
```

### Paso 5: Reiniciar

```bash
npm start
```

El bot carga automáticamente los servers habilitados del registry.

### Ejemplo completo: Agregar Brave Search

```bash
# 1. Crear cuenta en https://brave.com/search/api/ y obtener API key

# 2. Agregar al registry
node mcp-registry-cli.js add brave-search npx -y @modelcontextprotocol/server-brave-search

# 3. Editar mcp-registry.json y poner el token
# "brave-search": { "env": { "BRAVE_API_KEY": "tu-key" } }

# 4. Reiniciar
npm start

# 5. Probar en Telegram
# "Buscá qué tiempo hace en Madrid"
```

### Comandos útiles del CLI

```bash
node mcp-registry-cli.js list           # Ver habilitados
node mcp-registry-cli.js list --all     # Ver todos
node mcp-registry-cli.js info <id>      # Info detallada
node mcp-registry-cli.js search <query> # Buscar por tag
node mcp-registry-cli.js enable <id>    # Habilitar
node mcp-registry-cli.js disable <id>   # Deshabilitar
node mcp-registry-cli.js remove <id>    # Eliminar
```

---

## Cómo funciona la comunicación con el LLM

### Modelo mental

```
Node.js = El jefe que orquesta todo
OpenRouter = El asesor experto que responde preguntas
MCP Servers = Las herramientas que se ejecutan
```

### Flujo de una llamada al LLM

```
1. Node.js arma un request JSON:
   {
     model: "openrouter/free",
     messages: [...],
     tools: [{ name: "clima", parameters: {...} }]
   }

2. Node.js manda POST a https://openrouter.ai/api/v1/chat/completions

3. OpenRouter procesa y responde:
   - Si elige una tool: { tool_calls: [{ function: { name: "clima", arguments: {...} } }] }
   - Si responde directamente: { content: "La respuesta es..." }

4. Node.js procesa la respuesta:
   - Si hay tool_call → ejecuta la tool via MCP
   - Si no hay tool_call → retorna la respuesta
```

### Por qué parece que las IAs se comunican

No se comunican. Node.js hace múltiples llamadas HTTP a OpenRouter.
Cada "pensamiento" es una llamada independiente.
El historial se manda completo en cada llamada (no hay estado persistente).

---

## Key Learnings

1. **MCP es un protocolo estándar** — no una librería. Cualquier lenguaje lo puede implementar.
2. **Los MCP servers son procesos independientes** — se comunican por stdio con JSON-RPC.
3. **Node.js es el orquestador real** — las IAs solo responden preguntas.
4. **Function calling** es el mecanismo que permite al LLM elegir tools.
5. **El registry permite extensibilidad** — agregar un server sin modificar código.
6. **Los filtros de seguridad son esenciales** — prevenir inyección de código y prompts.
7. **Logging comprehensivo** es clave para debugging en sistemas con IAs.
