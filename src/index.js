/**
 * Telegram MCP Bot — Unified AI Architecture
 * 
 * Bot de Telegram con AI unificada:
 * - Una sola IA maneja: análisis, ejecución, y formateo
 * - 2 llamadas LLM máximo (vs 3 en la versión anterior)
 * - Filtrado de seguridad integrado
 * 
 * Flujo: Telegram → Unified AI → MCP → Unified AI → Telegram
 */

import { Bot } from "grammy";
import "dotenv/config";
import { processMessage } from "./unified-ai.js";
import { disconnectAll } from "./mcp-manager.js";
import { telegramLogger, systemLogger } from "./logger.js";

// ─── Config ─────────────────────────────────────────────────────────────────

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) {
  console.error("❌ Falta TELEGRAM_BOT_TOKEN en .env");
  process.exit(1);
}

// ─── Bot ────────────────────────────────────────────────────────────────────

const bot = new Bot(TOKEN);

// Historial de conversaciones por usuario (en memoria)
const conversations = new Map();

// ─── Comandos ───────────────────────────────────────────────────────────────

bot.command("start", (ctx) => {
  const chatId = ctx.chat.id;
  conversations.delete(chatId);
  
  telegramLogger.info("Comando /start recibido", { chatId });
  
  return ctx.reply(
    "🤖 Bot MCP — AI Unificada\n\n" +
    "Soy un asistente con una sola IA que puede:\n" +
    "• Consultar clima de ciudades\n" +
    "• Consultas BCRA (créditos, deudas, cheques)\n" +
    "• Cálculos matemáticos\n" +
    "• Buscar música en Discogs\n" +
    "• Consultar bases de datos SQLite\n\n" +
    "Escribime lo que necesités y yo decido qué herramienta usar.\n\n" +
    "/nueva - Empezar una conversación nueva\n" +
    "/herramientas - Ver qué puedo hacer"
  );
});

bot.command("nueva", (ctx) => {
  conversations.delete(ctx.chat.id);
  telegramLogger.info("Comando /nueva recibido", { chatId: ctx.chat.id });
  return ctx.reply("✅ Conversación reiniciada. ¿En qué te puedo ayudar?");
});

bot.command("herramientas", (ctx) => {
  telegramLogger.info("Comando /herramientas recibido", { chatId: ctx.chat.id });
  return ctx.reply(
    "🔧 Herramientas disponibles\n\n" +
    "🌤 Clima\n" +
    "• Clima actual de una ciudad\n" +
    "• Pronóstico 3 días\n\n" +
    "🏦 BCRA\n" +
    "• Consulta completa por CUIT\n" +
    "• Detalle de deudas\n" +
    "• Cheques rechazados\n\n" +
    "🔢 Calculadora\n" +
    "• Sumar, restar, multiplicar, dividir\n" +
    "• Expresiones matemáticas\n\n" +
    "🎵 Música (Discogs)\n" +
    "• Buscar artistas, álbumes, releases\n\n" +
    "🗄️ Base de datos (SQLite)\n" +
    "• Crear tablas, insertar, consultar datos\n\n" +
    "Ejemplos:\n" +
    '• "¿Qué tiempo hace en Buenos Aires?"\n' +
    '• "Consulta el CUIT 20123456789"\n' +
    '• "¿Cuánto es 45 * 12 + 3?"\n' +
    '• "Buscá el álbum Dark Side of the Moon"'
  );
});



// ─── Mensajes ───────────────────────────────────────────────────────────────

bot.on("message:text", async (ctx) => {
  const chatId = ctx.chat.id;
  const userId = ctx.from?.id;
  const text = ctx.message.text;

  telegramLogger.telegramIncoming(chatId, userId, text);

  // Indicar que está procesando
  await ctx.replyWithChatAction("typing");

  try {
    // Obtener historial del usuario
    const history = conversations.get(chatId) || [];

    // Procesar con el orquestador (que llama al executor)
    const result = await processMessage(text, history, chatId);

    // Log del resultado completo
    systemLogger.info("📊 Resultado del flujo completo", {
      chatId,
      executed: result.executed,
      toolsUsed: result.toolsUsed?.length || 0,
      duration: result.duration,
      securityAlert: result.securityAlert || false,
    });

    // Actualizar historial
    history.push({ role: "user", content: text });
    history.push({ role: "assistant", content: result.response });
    
    // Mantener solo los últimos 20 mensajes
    if (history.length > 20) {
      history.splice(0, history.length - 20);
    }
    conversations.set(chatId, history);

    // Enviar respuesta
    telegramLogger.telegramOutgoing(chatId, result.response);

    if (result.response.length > 4000) {
      const chunks = result.response.match(/.{1,4000}/gs) || [result.response];
      for (const chunk of chunks) {
        await ctx.reply(chunk);
      }
    } else {
      await ctx.reply(result.response);
    }
  } catch (err) {
    telegramLogger.error(`Error procesando mensaje:`, {
      chatId,
      error: err.message,
      stack: err.stack?.slice(0, 500),
    });
    await ctx.reply(
      "❌ Hubo un error procesando tu mensaje.\n\n" +
      "Si pediste una consulta al BCRA, verificá que el CUIT sea válido (11 dígitos).\n" +
      "Si el problema persiste, intentá de nuevo en unos segundos."
    );
  }
});

// ─── Documentos ─────────────────────────────────────────────────────────────

bot.on("message:document", async (ctx) => {
  const chatId = ctx.chat.id;
  const userId = ctx.from?.id;
  const doc = ctx.message.document;

  // Aceptar .txt y .csv
  const isTxt = doc.file_name?.endsWith(".txt");
  const isCsv = doc.file_name?.endsWith(".csv");
  
  if (!isTxt && !isCsv) {
    telegramLogger.info("Documento rechazado (no es .txt o .csv)", { chatId, fileName: doc.file_name });
    return ctx.reply("❌ Solo puedo procesar archivos .txt o .csv. Mandá el archivo como texto.");
  }

  telegramLogger.telegramIncoming(chatId, userId, `[Documento: ${doc.file_name}]`);

  try {
    await ctx.replyWithChatAction("typing");

    // Descargar el archivo de Telegram
    const file = await ctx.api.getFile(doc.file_id);
    const fileUrl = `https://api.telegram.org/file/bot${TOKEN}/${file.file_path}`;

    const response = await fetch(fileUrl);
    if (!response.ok) {
      throw new Error(`Error descargando archivo: ${response.status}`);
    }

    const content = await response.text();

    if (content.length > 50000) {
      return ctx.reply("❌ El archivo es muy grande (más de 50KB). Mandá uno más chico.");
    }

    systemLogger.info("📄 Archivo descargado", { chatId, fileName: doc.file_name, size: content.length });

    // Guardar archivo en uploads/
    const { mkdirSync, writeFileSync } = await import("fs");
    const { join, dirname } = await import("path");
    const { fileURLToPath } = await import("url");
    
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const uploadsDir = join(__dirname, "../uploads");
    mkdirSync(uploadsDir, { recursive: true });
    
    const filePath = join(uploadsDir, doc.file_name);
    writeFileSync(filePath, content, "utf8");
    
    systemLogger.info("📁 Archivo guardado", { chatId, filePath });

    let filePrompt;
    
    if (isCsv) {
      // Para CSV: usar el MCP de CSV processor
      filePrompt = `El usuario mandó un archivo CSV llamado "${doc.file_name}" que se guardó en "${filePath}". Usá la herramienta csv_info para analizar el archivo y mostrale al usuario un resumen de qué contiene (columnas, filas, vista previa).`;
    } else {
      // Para .txt: resumir contenido
      filePrompt = `El usuario mandó un archivo llamado "${doc.file_name}" con este contenido:\n\n---\n${content}\n---\n\nResumí el contenido del archivo de forma clara y concisa.`;
    }

    const history = conversations.get(chatId) || [];
    const result = await processMessage(filePrompt, history, chatId);

    // Actualizar historial
    history.push({ role: "user", content: `[Archivo: ${doc.file_name}]` });
    history.push({ role: "assistant", content: result.response });

    if (history.length > 20) {
      history.splice(0, history.length - 20);
    }
    conversations.set(chatId, history);

    // Enviar respuesta
    telegramLogger.telegramOutgoing(chatId, result.response);

    if (result.response.length > 4000) {
      const chunks = result.response.match(/.{1,4000}/gs) || [result.response];
      for (const chunk of chunks) {
        await ctx.reply(chunk);
      }
    } else {
      await ctx.reply(result.response);
    }
  } catch (err) {
    telegramLogger.error(`Error procesando documento:`, {
      chatId,
      error: err.message,
      stack: err.stack?.slice(0, 500),
    });
    await ctx.reply("❌ Error procesando el archivo. Intentá de nuevo.");
  }
});

// ─── Error handling ─────────────────────────────────────────────────────────

bot.catch((err) => {
  telegramLogger.error("Error en bot:", { error: err.message });
});

// ─── Start ──────────────────────────────────────────────────────────────────

async function main() {
  systemLogger.info("🤖 Iniciando Telegram MCP Bot (Unified AI)...");
  
  const botInfo = await bot.api.getMe();
  systemLogger.info(`✅ Bot conectado: @${botInfo.username}`, {
    botId: botInfo.id,
    username: botInfo.username,
    canJoinGroups: botInfo.can_join_groups,
  });
  
  bot.start({
    onStart: () => systemLogger.info("🚀 Bot escuchando mensajes..."),
  });
}

// Graceful shutdown
process.on("SIGINT", async () => {
  systemLogger.info("🛑 Cerrando bot...");
  await disconnectAll();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  systemLogger.info("🛑 Cerrando bot...");
  await disconnectAll();
  process.exit(0);
});

main().catch((err) => {
  systemLogger.error("❌ Error fatal:", { error: err.message, stack: err.stack });
  process.exit(1);
});
