---
id: csv-sqlite
name: CSV to SQLite
description: Importa archivos CSV a SQLite usando bash para parsear
trigger: csv, importar datos, base de datos, tabla, spreadsheet, insertar datos
mcpServer: csv-sqlite
mcpTool: preview_csv, import_csv_to_sqlite, execute_sql, list_tables
parameters:
  file_path: string (required)
---

# CSV to SQLite MCP Server

Importa archivos CSV a SQLite usando bash/awk para parsear.

## Herramientas Disponibles

### preview_csv
Muestra preview del CSV ANTES de importar. Muestra headers, tipos inferidos, y primeras filas.

```json
{
  "tool": "preview_csv",
  "args": {
    "file_path": "/ruta/archivo.csv",
    "delimiter": ",",
    "preview_rows": 10
  }
}
```

**IMPORTANTE:** Siempre usá esta herramienta PRIMERO para verificar que el CSV se ve bien antes de importar.

---

### import_csv_to_sqlite
Importa un CSV completo a una tabla SQLite. Crea la tabla automáticamente.

```json
{
  "tool": "import_csv_to_sqlite",
  "args": {
    "file_path": "/ruta/archivo.csv",
    "table_name": "nombre_tabla",
    "delimiter": ","
  }
}
```

**Parámetros:**
- `file_path`: Ruta al CSV (requerido)
- `table_name`: Nombre de la tabla (opcional, default: nombre del archivo)
- `delimiter`: Delimitador (opcional, auto-detecta)
- `db_path`: Ruta a la DB (opcional, default: ./data/bot.db)

**Flujo:**
1. Valida el CSV
2. Auto-detecta delimitador
3. Lee headers y crea tabla con tipos inferidos (INTEGER, REAL, TEXT)
4. Parsea datos con bash
5. Inserta en batches de 100 filas
6. Devuelve resumen

---

### execute_sql
Ejecuta queries SQL directas para verificar datos.

```json
{
  "tool": "execute_sql",
  "args": {
    "query": "SELECT * FROM clientes WHERE edad > 30"
  }
}
```

---

### list_tables
Lista todas las tablas y su estructura.

```json
{
  "tool": "list_tables",
  "args": {}
}
```

## Ejemplo de Uso Completo

**Usuario:** "Importá este CSV de clientes a la base de datos"

**Flujo correcto:**
1. Primero `preview_csv` para mostrar qué se va a importar
2. Si está bien, `import_csv_to_sqlite` para importar
3. Verificar con `execute_sql`: `SELECT COUNT(*) FROM tabla`

## Notas Importantes

- El `file_path` debe ser la ruta COMPLETA al archivo
- El delimitador se auto-detecta (coma, punto y coma, tab)
- Los tipos de columna se infieren de los primeros 50 registros
- La DB por defecto está en `telegram-mcp-bot/data/bot.db`
- Los batches fallidos se reintenta fila por fila
