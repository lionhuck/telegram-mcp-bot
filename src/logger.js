/**
 * Logger System
 * 
 * Sistema de logging a consola para el bot.
 * Solo output a terminal — no genera archivos.
 * 
 * Formato de cada log:
 * [TIMESTAMP] [LEVEL] [COMPONENT] message
 * 
 * Componentes: TELEGRAM, ORCHESTRATOR, EXECUTOR, MCP, SKILL, SYSTEM
 */

// Colores para consola
const COLORS = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

const LEVEL_COLORS = {
  INFO: COLORS.green,
  WARN: COLORS.yellow,
  ERROR: COLORS.red,
  DEBUG: COLORS.gray,
  TRACE: COLORS.cyan,
};

/**
 * Clase Logger — solo consola
 */
class Logger {
  constructor(component) {
    this.component = component;
  }

  formatTimestamp() {
    return new Date().toISOString();
  }

  logToConsole(level, message, data = null) {
    const color = LEVEL_COLORS[level] || COLORS.reset;
    const timestamp = this.formatTimestamp().slice(11, 19);
    const component = `[${this.component}]`.padEnd(20);
    
    let output = `${COLORS.gray}${timestamp}${COLORS.reset} ${color}${level}${COLORS.reset} ${component} ${message}`;
    
    if (data) {
      output += `\n${COLORS.gray}${JSON.stringify(data, null, 2).split("\n").join("\n" + " ".repeat(42))}${COLORS.reset}`;
    }
    
    console.log(output);
  }

  info(message, data = null) {
    this.logToConsole("INFO", message, data);
  }

  warn(message, data = null) {
    this.logToConsole("WARN", message, data);
  }

  error(message, data = null) {
    this.logToConsole("ERROR", message, data);
  }

  debug(message, data = null) {
    this.logToConsole("DEBUG", message, data);
  }

  trace(message, data = null) {
    this.logToConsole("TRACE", message, data);
  }

  // ─── Métodos especializados ───────────────────────────────────────────────

  telegramIncoming(chatId, userId, text) {
    this.info("📱 Mensaje recibido de Telegram", {
      chatId,
      userId,
      text: text.slice(0, 200),
      fullLength: text.length,
    });
  }

  telegramOutgoing(chatId, text, parseMode = null) {
    this.info("📤 Respuesta enviada a Telegram", {
      chatId,
      text: text.slice(0, 200),
      fullLength: text.length,
      parseMode,
    });
  }

  orchestratorDecision(input, decision, reasoning = null) {
    this.info("🧠 Orquestador decidió", {
      input: input.slice(0, 100),
      decision,
      reasoning: reasoning?.slice(0, 200),
    });
  }

  securityAlert(type, input, details = null) {
    this.warn("🚨 ALERTA DE SEGURIDAD", {
      type,
      input: input.slice(0, 200),
      details,
    });
  }

  skillSelected(skillName, confidence, reason) {
    this.info("🎯 Skill seleccionada", {
      skillName,
      confidence,
      reason: reason?.slice(0, 200),
    });
  }

  mcpToolCall(serverId, toolName, args, result = null) {
    this.info("🔧 Tool MCP ejecutada", {
      serverId,
      toolName,
      args,
      resultPreview: result?.content?.[0]?.text?.slice(0, 200),
    });
  }

  executorResponse(taskId, result, duration = null) {
    this.info("📨 Executor devolvió resultado", {
      taskId,
      resultPreview: typeof result === "string" ? result.slice(0, 200) : "object",
      duration: duration ? `${duration}ms` : null,
    });
  }

  flowStart(flowId, userId, message) {
    this.info("═══════════════════════════════════════════", {
      flowId,
      userId,
      message: message.slice(0, 200),
    });
  }

  flowEnd(flowId, duration = null) {
    this.info("═══════════════════════════════════════════", {
      flowId,
      duration: duration ? `${duration}ms` : null,
    });
  }
}

// ─── Logger singleton por componente ────────────────────────────────────────

export function createLogger(component) {
  return new Logger(component);
}

// Loggers predefinidos
export const telegramLogger = createLogger("TELEGRAM");
export const orchestratorLogger = createLogger("ORCHESTRATOR");
export const executorLogger = createLogger("EXECUTOR");
export const mcpLogger = createLogger("MCP");
export const skillLogger = createLogger("SKILL");
export const systemLogger = createLogger("SYSTEM");
