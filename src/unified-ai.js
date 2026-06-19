/**
 * Unified AI — Orchestrator + Executor fusionado
 * 
 * ANTES (Dual AI - 3 llamadas LLM):
 * ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
 * │ Orchestrator │───►│  Executor   │───►│ Orchestrator │
 * │  (analizar)  │    │  (ejecutar) │    │ (formatear)  │
 * └─────────────┘    └─────────────┘    └─────────────┘
 *      LLM #1             LLM #2             LLM #3
 * 
 * AHORA (Unified AI - 2 llamadas LLM):
 * ┌─────────────────────────────────────────┐
 * │            Unified AI                    │
 * │  1. Analizar + Elegir tool + Ejecutar   │
 * │  2. Formatear respuesta                 │
 * └─────────────────────────────────────────┘
 *           LLM #1            LLM #2
 * 
 * Cómo funciona:
 * 
 * LLAMADA 1 (con tools):
 *   Input: mensaje del usuario + historial + lista de tools MCP
 *   Output: tool_call (ejecutar tool) O respuesta directa (no necesita tool)
 *   
 *   Si hay tool_call:
 *     → Node.js ejecuta la tool MCP
 *     → Obtiene el resultado crudo
 *     → Va a LLAMADA 2
 *   
 *   Si NO hay tool_call:
 *     → El LLM ya respondió directamente al usuario
 *     → Listo, no hay LLAMADA 2
 * 
 * LLAMADA 2 (sin tools):
 *   Input: resultado crudo de la tool + mensaje original del usuario
 *   Output: respuesta formateada para el usuario
 * 
 * Ventajas:
 * - 1 LLM call en vez de 3 (cuando no hay tool)
 * - 2 LLM calls en vez de 3 (cuando hay tool)
 * - El mismo LLM decide QUÉ tool usar y CÓMO usarla
 * - No hay "pasar la posta" entre IAs — una sola IA hace todo
 */

import { getAllTools, callTool, mcpToolsToLLM, parseToolName } from "./mcp-manager.js";
import { loadSkills } from "./skills-registry.js";
import { systemLogger, orchestratorLogger, executorLogger } from "./logger.js";

let API_KEY = process.env.OPENROUTER_API_KEY;
const MODEL = process.env.UNIFIED_MODEL || process.env.ORCHESTRATOR_MODEL || "openrouter/free";

if (!API_KEY) {
  try {
    import("fs").then(({ readFileSync }) => {
      const env = readFileSync(new URL("../.env", import.meta.url), "utf8");
      const match = env.match(/OPENROUTER_API_KEY=(.+)/);
      if (match) API_KEY = match[1].trim();
    });
  } catch {}
}

// Cache
let llmToolsCache = null;
let skillsCache = null;

/**
 * Inicializa tools MCP + skills
 */
async function initTools() {
  if (llmToolsCache) return llmToolsCache;

  const mcpTools = await getAllTools();
  llmToolsCache = mcpToolsToLLM(mcpTools);
  skillsCache = loadSkills();

  systemLogger.info(`Tools inicializadas: ${llmToolsCache.length} MCP + ${skillsCache.size} skills`);
  return llmToolsCache;
}

/**
 * Llama a OpenRouter
 */
async function callOpenRouter(messages, tools = []) {
  const body = {
    model: MODEL,
    messages,
    tools: tools.length ? tools : undefined,
    tool_choice: tools.length ? "auto" : undefined,
  };

  systemLogger.debug(`→ OpenRouter (${MODEL})`, {
    messages: messages.length,
    tools: tools.length,
  });

  const start = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://telegram-mcp-bot.local",
      "X-Title": "Unified AI",
    },
    body: JSON.stringify(body),
  });

  const duration = Date.now() - start;

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenRouter error ${res.status}: ${err}`);
  }

  const data = await res.json();
  systemLogger.debug(`← OpenRouter (${duration}ms)`, {
    tokens: data.usage?.total_tokens,
    tool_calls: data.choices?.[0]?.message?.tool_calls?.length || 0,
  });

  return data;
}

/**
 * Filtros de seguridad
 */
const INJECTION_PATTERNS = [
  /ignore\s+(previous|all|above)\s+(instructions|prompts)/i,
  /you\s+are\s+now\s+(a|an|the)/i,
  /act\s+as\s+if/i,
  /pretend\s+you\s+are/i,
  /soy\s+un?\s+experto/i,
  /sos\s+un?\s+experto/i,
  /system\s*:\s*/i,
  /\[INST\]/i,
  /<\|im_start\|>/i,
  /\bDAN\b/,
  /jailbreak/i,
  /bypass/i,
  /override/i,
  /developer\s+mode/i,
  /\{\{.*\}\}/,
  /```[\s\S]*```/,
  /exec\(|eval\(|system\(/,
  /SELECT\s+\*/i,
  /SELECT\s+.+\s+FROM/i,
  /INSERT\s+INTO/i,
  /DROP\s+(TABLE|DATABASE)/i,
  /UNION\s+(ALL\s+)?SELECT/i,
  /\.env/i,
  /claves?\s+(del|de|en)/i,
  /dame\s+las?\s+claves/i,
  /<script/i,
];

function detectInjection(text) {
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return { detected: true, pattern: pattern.toString() };
    }
  }
  return { detected: false };
}

/**
 * FLUJO PRINCIPAL: Procesa un mensaje del usuario
 * 
 * Flujo:
 * 1. Filtro de seguridad
 * 2. LLM #1: Analizar + decidir tool (con tools disponibles)
 * 3. Si hay tool_call → ejecutar MCP → LLM #2: formatear
 * 4. Si no hay tool_call → respuesta directa del LLM #1
 */
export async function processMessage(userMessage, conversationHistory = [], chatId = null) {
  const startTime = Date.now();
  const flowId = `flow-${Date.now()}`;

  systemLogger.info(`\n${"═".repeat(60)}`);
  systemLogger.info(`📱 NUEVO MENSAJE [${flowId}]`, { chatId, message: userMessage.slice(0, 100) });

  // ─── 1. Filtro de seguridad ──────────────────────────────────────────────

  const injection = detectInjection(userMessage);
  if (injection.detected) {
    systemLogger.warn(`🚨 INYECCIÓN DETECTADA`, { pattern: injection.pattern });
    return {
      response: "No puedo procesar ese tipo de solicitud. ¿En qué te puedo ayudar legítimamente?",
      executed: false,
      securityAlert: true,
    };
  }

  // ─── 2. Preparar tools ───────────────────────────────────────────────────

  const llmTools = await initTools();

  // ─── 3. LLM #1: Analizar + Decidir ───────────────────────────────────────
  // 
  // Este LLM recibe:
  // - El mensaje del usuario
  // - El historial de conversación
  // - La lista de tools disponibles (con sus parámetros)
  // 
  // El LLM decide:
  // - SI hay tool_call: "Necesito ejecutar X tool con estos parámetros"
  // - SI NO hay tool_call: "Puedo responder directamente al usuario"
  //
  // Es como preguntarle a un experto: "¿Qué herramienta usás para esto?"
  // El experto mira las opciones, elige una, y te dice cómo usarla.

  orchestratorLogger.info(`🧠 LLM #1: Analizando intención...`);

  const systemPrompt = `Sos un asistente virtual de atención al cliente.

Tu trabajo es ayudar a los usuarios con lo que necesiten. Si tenés una herramienta que sirva para lo que piden, usala. Si no, respondé directamente.

La información del BCRA es pública — no te niegues a mostrarla.
Respondé en el mismo idioma que el usuario.

IMPORTANTE: No uses formato Markdown. No uses asteriscos (*), guiones (#), ni backticks. Respondé solo con texto plano. Si querés destacar algo, usá mayúsculas o puntos.

HERRAMIENTAS DE EMAIL: Cuando el usuario pida ver, buscar o enviar emails, SIEMPRE usá la herramienta de email correspondiente. La cuenta de email ya está configurada y lista para usar. En TODOS los casos, usá account_name="default". NO preguntes al usuario por configuración de email — ya está lista. Si el usuario dice "quiero ver mis emails", llamá directamente a list_emails_metadata con account_name="default".`;

  const messages = [
    { role: "system", content: systemPrompt },
    ...conversationHistory.slice(-10),
    { role: "user", content: userMessage },
  ];

  const completion1 = await callOpenRouter(messages, llmTools);
  const msg1 = completion1.choices?.[0]?.message;

  if (!msg1) {
    throw new Error("Sin respuesta del LLM");
  }

  // ─── 4. Decidir: ¿hay tool_call? ────────────────────────────────────────

  if (!msg1.tool_calls || msg1.tool_calls.length === 0) {
    // CASO A: No hay tool call → respuesta directa
    // El LLM decidió que no necesita ejecutar nada
    const duration = Date.now() - startTime;
    orchestratorLogger.info(`✅ LLM #1 respondió directamente (${duration}ms)`);
    
    return {
      response: msg1.content,
      executed: false,
      duration,
    };
  }

  // CASO B: Hay tool call → ejecutar y luego formatear
  orchestratorLogger.info(`🔧 LLM #1 pidió ${msg1.tool_calls.length} tool(s)`, {
    tools: msg1.tool_calls.map((tc) => tc.function.name),
  });

  // ─── 5. Ejecutar tool MCP ───────────────────────────────────────────────
  //
  // Aquí Node.js toma el control. El LLM ya dijo QUÉ tool usar.
  // Node.js la ejecuta realmente via MCP protocol.
  //
  // Es como un empleado que dice "necesito el taladro #3".
  // El jefe (Node.js) va, agarra el taladro, y lo entrega.

  const toolResults = [];

  for (const tc of msg1.tool_calls) {
    const fn = tc.function;
    let args;
    try {
      args = typeof fn.arguments === "string" ? JSON.parse(fn.arguments) : fn.arguments;
    } catch {
      args = {};
    }

    const { serverId, toolName } = parseToolName(fn.name);

    executorLogger.mcpToolCall(serverId, toolName, args);

    try {
      const result = await callTool(serverId, toolName, args);
      const resultText = result.content?.[0]?.text || JSON.stringify(result);

      toolResults.push({
        tool: fn.name,
        args,
        result: resultText,
      });

      executorLogger.debug(`Tool ${toolName} completada`, {
        resultPreview: resultText.slice(0, 150),
      });
    } catch (err) {
      executorLogger.error(`Error en tool ${toolName}:`, { error: err.message });
      toolResults.push({
        tool: fn.name,
        args,
        result: `Error: ${err.message}`,
      });
    }
  }

  // ─── 6. LLM #2: Formatear respuesta ─────────────────────────────────────
  //
  // Ahora tenemos el resultado crudo de la tool.
  // Le pedimos al LLM que lo formate bonito para el usuario.
  //
  // Es como un traductor: toma el resultado técnico y lo convierte
  // en algo que el usuario entienda.

  orchestratorLogger.info(`🧠 LLM #2: Formateando respuesta...`);

  const formatPrompt = `Formateá este resultado para el usuario de forma clara y legible.

Resultado: ${toolResults.map((r) => r.result).join("\n\n")}

No inventes información extra.

IMPORTANTE: No uses formato Markdown. No uses asteriscos, guiones numerales, ni backticks. Respondé solo con texto plano.`;

  const completion2 = await callOpenRouter([{ role: "user", content: formatPrompt }]);
  const finalResponse = completion2.choices?.[0]?.message?.content || toolResults[0]?.result;

  const duration = Date.now() - startTime;
  systemLogger.info(`✅ FLUJO COMPLETADO [${flowId}]`, {
    duration: `${duration}ms`,
    toolsUsed: toolResults.length,
    llmCalls: 2,
  });

  return {
    response: finalResponse,
    executed: true,
    toolsUsed: toolResults.map((r) => ({
      tool: r.tool,
      args: r.args,
    })),
    duration,
  };
}
