#!/usr/bin/env node
/**
 * MCP Registry CLI
 * 
 * Herramienta para gestionar servidores MCP externos.
 * 
 * Uso:
 *   node mcp-registry-cli.js list                  - Listar todos los servers
 *   node mcp-registry-cli.js list --enabled        - Listar solo los habilitados
 *   node mcp-registry-cli.js add <id> <config>     - Agregar un server
 *   node mcp-registry-cli.js remove <id>           - Eliminar un server
 *   node mcp-registry-cli.js enable <id>           - Habilitar un server
 *   node mcp-registry-cli.js disable <id>          - Deshabilitar un server
 *   node mcp-registry-cli.js info <id>             - Ver info detallada
 *   node mcp-registry-cli.js search <query>        - Buscar servers por tag/descripción
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = join(__dirname, "mcp-registry.json");

// ─── Helpers ────────────────────────────────────────────────────────────────

function loadRegistry() {
  if (!existsSync(REGISTRY_PATH)) {
    return { version: 1, description: "MCP Server Registry", servers: {} };
  }
  return JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
}

function saveRegistry(registry) {
  writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");
}

function printTable(rows, headers) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] || "").length))
  );
  
  const header = headers.map((h, i) => h.padEnd(widths[i])).join("  ");
  const separator = widths.map((w) => "─".repeat(w)).join("──");
  const lines = rows.map((r) => r.map((c, i) => (c || "").padEnd(widths[i])).join("  "));
  
  console.log(`\n${header}`);
  console.log(separator);
  lines.forEach((l) => console.log(l));
  console.log();
}

// ─── Comandos ───────────────────────────────────────────────────────────────

const commands = {
  list(args) {
    const registry = loadRegistry();
    const showAll = args.includes("--all");
    
    const servers = Object.entries(registry.servers)
      .filter(([_, s]) => showAll || s.enabled)
      .map(([id, s]) => [
        id,
        s.name,
        s.enabled ? "✅" : "❌",
        (s.tags || []).join(", "),
        s.source || "local",
      ]);
    
    printTable(servers, ["ID", "Nombre", "Estado", "Tags", "Origen"]);
    console.log(`Total: ${servers.length} servers`);
  },

  add(args) {
    if (args.length < 2) {
      console.error("Uso: mcp-registry-cli.js add <id> <command> [args...]");
      console.error("Ejemplo: mcp-registry-cli.js add mi-server npx -y @mi-paquete/server");
      process.exit(1);
    }
    
    const [id, command, ...rest] = args;
    const registry = loadRegistry();
    
    if (registry.servers[id]) {
      console.error(`❌ El server "${id}" ya existe. Usá "remove" primero.`);
      process.exit(1);
    }
    
    // Parsear args: si empiezan con - son flags, sino son args del server
    const serverArgs = [];
    const serverEnv = {};
    let i = 0;
    
    while (i < rest.length) {
      if (rest[i] === "--env" && rest[i + 1]) {
        const [key, value] = rest[i + 1].split("=");
        serverEnv[key] = value || "";
        i += 2;
      } else {
        serverArgs.push(rest[i]);
        i++;
      }
    }
    
    registry.servers[id] = {
      name: id,
      description: "",
      command,
      args: serverArgs,
      env: serverEnv,
      enabled: true,
      source: "manual",
      tags: [],
    };
    
    saveRegistry(registry);
    console.log(`✅ Server "${id}" agregado.`);
  },

  remove(args) {
    const [id] = args;
    if (!id) {
      console.error("Uso: mcp-registry-cli.js remove <id>");
      process.exit(1);
    }
    
    const registry = loadRegistry();
    if (!registry.servers[id]) {
      console.error(`❌ Server "${id}" no encontrado.`);
      process.exit(1);
    }
    
    delete registry.servers[id];
    saveRegistry(registry);
    console.log(`✅ Server "${id}" eliminado.`);
  },

  enable(args) {
    const [id] = args;
    if (!id) {
      console.error("Uso: mcp-registry-cli.js enable <id>");
      process.exit(1);
    }
    
    const registry = loadRegistry();
    if (!registry.servers[id]) {
      console.error(`❌ Server "${id}" no encontrado.`);
      process.exit(1);
    }
    
    registry.servers[id].enabled = true;
    saveRegistry(registry);
    console.log(`✅ Server "${id}" habilitado.`);
  },

  disable(args) {
    const [id] = args;
    if (!id) {
      console.error("Uso: mcp-registry-cli.js disable <id>");
      process.exit(1);
    }
    
    const registry = loadRegistry();
    if (!registry.servers[id]) {
      console.error(`❌ Server "${id}" no encontrado.`);
      process.exit(1);
    }
    
    registry.servers[id].enabled = false;
    saveRegistry(registry);
    console.log(`✅ Server "${id}" deshabilitado.`);
  },

  info(args) {
    const [id] = args;
    if (!id) {
      console.error("Uso: mcp-registry-cli.js info <id>");
      process.exit(1);
    }
    
    const registry = loadRegistry();
    const server = registry.servers[id];
    
    if (!server) {
      console.error(`❌ Server "${id}" no encontrado.`);
      process.exit(1);
    }
    
    console.log(`\n📌 ${server.name} (${id})`);
    console.log(`   ${server.description || "Sin descripción"}`);
    console.log(`   Estado: ${server.enabled ? "✅ Habilitado" : "❌ Deshabilitado"}`);
    console.log(`   Comando: ${server.command} ${(server.args || []).join(" ")}`);
    console.log(`   Origen: ${server.source || "desconocido"}`);
    console.log(`   Tags: ${(server.tags || []).join(", ") || "ninguno"}`);
    
    if (server.env && Object.keys(server.env).length > 0) {
      console.log(`   Variables de entorno:`);
      for (const [key, value] of Object.entries(server.env)) {
        const display = value ? "*****" : "(no configurado)";
        console.log(`     ${key}: ${display}`);
      }
    }
    console.log();
  },

  search(args) {
    const query = args.join(" ").toLowerCase();
    if (!query) {
      console.error("Uso: mcp-registry-cli.js search <query>");
      process.exit(1);
    }
    
    const registry = loadRegistry();
    const results = Object.entries(registry.servers)
      .filter(([id, s]) => {
        const searchText = `${id} ${s.name} ${s.description} ${(s.tags || []).join(" ")}`.toLowerCase();
        return searchText.includes(query);
      })
      .map(([id, s]) => [id, s.name, s.description?.slice(0, 50) || "", (s.tags || []).join(", ")]);
    
    if (results.length === 0) {
      console.log("No se encontraron servers.");
    } else {
      printTable(results, ["ID", "Nombre", "Descripción", "Tags"]);
      console.log(`Encontrados: ${results.length}`);
    }
  },
};

// ─── Main ───────────────────────────────────────────────────────────────────

const [command, ...args] = process.argv.slice(2);

if (!command || !commands[command]) {
  console.log(`
MCP Registry CLI — Gestión de servidores MCP externos

Comandos:
  list [--all]              Listar servers (solo habilitados por defecto)
  add <id> <cmd> [args]     Agregar un server nuevo
  remove <id>               Eliminar un server
  enable <id>               Habilitar un server
  disable <id>              Deshabilitar un server
  info <id>                 Ver info detallada
  search <query>            Buscar por tag o descripción

Ejemplos:
  node mcp-registry-cli.js list
  node mcp-registry-cli.js add mi-api npx -y @mi-paquete/server
  node mcp-registry-cli.js enable filesystem
  node mcp-registry-cli.js search database
`);
  process.exit(0);
}

commands[command](args);
