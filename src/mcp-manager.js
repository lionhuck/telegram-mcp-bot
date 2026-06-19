/**
 * MCP Client Manager — Soporte para servers locales y externos
 * 
 * Gestiona conexiones a múltiples servidores MCP:
 * - Servers locales (hardcoded en MCP_SERVERS)
 * - Servers externos (desde mcp-registry.json)
 * 
 * Flujo de carga:
 * 1. Carga servers locales (clima, BCRA, calculadora)
 * 2. Carga mcp-registry.json
 * 3. Filtra solo los habilitados
 * 4. Los agrega al pool de servers disponibles
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { mcpLogger } from "./logger.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MCP_LAB_DIR = join(__dirname, "../../mcp-lab");
const REGISTRY_PATH = join(__dirname, "../mcp-registry.json");

// ─── Servers locales (siempre cargados) ─────────────────────────────────────
// Solo BCRA para testing. El csv-sqlite viene del registry.

const LOCAL_SERVERS = {
  bcra: {
    name: "BCRA",
    command: "node",
    args: [join(MCP_LAB_DIR, "05-bcra-consulta/server.js")],
    source: "local",
  },
};

// ─── Cache de servers fusionados ────────────────────────────────────────────

let mergedServersCache = null;

/**
 * Carga el registry de MCP servers externos
 */
function loadExternalRegistry() {
  if (!existsSync(REGISTRY_PATH)) {
    return {};
  }

  try {
    const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
    const enabled = {};

    for (const [id, server] of Object.entries(registry.servers || {})) {
      if (server.enabled) {
        enabled[id] = {
          name: server.name || id,
          command: server.command,
          args: server.args || [],
          env: server.env || {},
          source: server.source || "registry",
          tags: server.tags || [],
        };
      }
    }

    return enabled;
  } catch (err) {
    mcpLogger.error("Error cargando registry externo:", { error: err.message });
    return {};
  }
}

/**
 * Obtiene todos los servers fusionados (locales + externos)
 */
function getAllServers() {
  if (mergedServersCache) return mergedServersCache;

  const externalServers = loadExternalRegistry();
  mergedServersCache = { ...LOCAL_SERVERS, ...externalServers };

  mcpLogger.info(`Servers cargados: ${Object.keys(LOCAL_SERVERS).length} locales + ${Object.keys(externalServers).length} externos`);

  return mergedServersCache;
}

// ─── Clientes activos ──────────────────────────────────────────────────────

const clients = new Map();

/**
 * Conecta a un servidor MCP y devuelve el cliente
 */
export async function getMcpClient(serverId) {
  if (clients.has(serverId)) {
    return clients.get(serverId);
  }

  const servers = getAllServers();
  const config = servers[serverId];

  if (!config) {
    throw new Error(`Servidor MCP desconocido: ${serverId}. Disponibles: ${Object.keys(servers).join(", ")}`);
  }

  mcpLogger.info(`Conectando a ${config.name} (${serverId})...`, {
    command: config.command,
    args: config.args,
    source: config.source,
  });

  const env = { ...process.env, ...(config.env || {}) };

  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args,
    env,
  });

  const client = new Client({
    name: `telegram-bot-${serverId}`,
    version: "1.0.0",
  });

  await client.connect(transport);
  clients.set(serverId, client);

  mcpLogger.info(`✅ Conectado a ${config.name}`);
  return client;
}

/**
 * Obtiene todas las tools de todos los servidores MCP habilitados
 */
export async function getAllTools() {
  const allTools = [];
  const servers = getAllServers();

  for (const [serverId, config] of Object.entries(servers)) {
    try {
      const client = await getMcpClient(serverId);
      const { tools } = await client.listTools();

      for (const tool of tools) {
        allTools.push({
          ...tool,
          serverId,
          serverName: config.name,
          source: config.source,
        });
      }

      mcpLogger.debug(`${config.name}: ${tools.length} tools`);
    } catch (err) {
      mcpLogger.error(`Error listando tools de ${config.name}:`, {
        error: err.message,
        serverId,
      });
    }
  }

  return allTools;
}

/**
 * Ejecuta una tool en el servidor MCP correspondiente
 * Intenta con el nombre original, y si falla, prueba con guiones bajos ↔ medios
 */
export async function callTool(serverId, toolName, args) {
  const client = await getMcpClient(serverId);
  
  // Intentar con el nombre original primero
  try {
    const result = await client.callTool({ name: toolName, arguments: args });
    return result;
  } catch (err) {
    // Si falló con "not found", intentar variación alternativa
    if (err.message?.includes("not found")) {
      const altName = toolName.includes("_")
        ? toolName.replace(/_/g, "-")   // guiones bajos → medios
        : toolName.replace(/-/g, "_");  // medios → guiones bajos
      
      console.log(`[MCP] Tool "${toolName}" no encontrada, intentando "${altName}"`);
      const result = await client.callTool({ name: altName, arguments: args });
      return result;
    }
    throw err;
  }
}

/**
 * Convierte tools MCP al formato de function calling para LLMs
 */
export function mcpToolsToLLM(mcpTools) {
  return mcpTools.map((t) => {
    // Agregar nota especial para herramientas de email
    let description = `[${t.serverName}] ${t.description}`;
    if (t.serverId === "email") {
      description += " | IMPORTANTE: SIEMPRE usar account_name='default'";
    }
    
    return {
      type: "function",
      function: {
        name: `${t.serverId}__${t.name}`,
        description,
        parameters: t.inputSchema || { type: "object", properties: {} },
      },
    };
  });
}

/**
 * Parsea el nombre de tool: "bcra__bcra_consulta_cuit" → { serverId: "bcra", toolName: "bcra_consulta_cuit" }
 */
export function parseToolName(fullName) {
  const [serverId, ...rest] = fullName.split("__");
  return {
    serverId,
    toolName: rest.join("__"),
  };
}

/**
 * Desconecta todos los clientes
 */
export async function disconnectAll() {
  for (const [serverId, client] of clients) {
    try {
      await client.close();
      mcpLogger.info(`Desconectado de ${serverId}`);
    } catch (err) {
      mcpLogger.error(`Error desconectando ${serverId}:`, { error: err.message });
    }
  }
  clients.clear();
  mergedServersCache = null;
}

/**
 * Obtiene info del registry para mostrar al usuario
 */
export function getRegistryInfo() {
  const servers = getAllServers();
  return Object.entries(servers).map(([id, s]) => ({
    id,
    name: s.name,
    source: s.source,
    tags: s.tags || [],
    connected: clients.has(id),
  }));
}
