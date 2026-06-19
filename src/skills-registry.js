/**
 * Skills Registry
 * 
 * Sistema de skills que define qué herramientas están disponibles,
 * cuándo usarlas, y cómo interpretarlas.
 * 
 * Cada skill es un archivo .md con metadata YAML frontmatter.
 */

import { readFileSync, readdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { skillLogger } from "./logger.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = join(__dirname, "skills");

/**
 * Parsea frontmatter YAML simple (sin dependencias)
 */
function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) return { metadata: {}, content };

  const [_, yaml, body] = match;
  const metadata = {};

  for (const line of yaml.split("\n")) {
    const [key, ...valueParts] = line.split(":");
    if (key && valueParts.length) {
      metadata[key.trim()] = valueParts.join(":").trim();
    }
  }

  return { metadata, content: body };
}

/**
 * Carga todas las skills del directorio
 */
export function loadSkills() {
  const skills = new Map();

  if (!existsSync(SKILLS_DIR)) {
    skillLogger.warn("Directorio de skills no encontrado");
    return skills;
  }

  const files = readdirSync(SKILLS_DIR).filter((f) => f.endsWith(".md"));

  for (const file of files) {
    try {
      const raw = readFileSync(join(SKILLS_DIR, file), "utf8");
      const { metadata, content } = parseFrontmatter(raw);

      const skill = {
        id: metadata.id || file.replace(".md", ""),
        name: metadata.name || file.replace(".md", ""),
        description: metadata.description || "",
        trigger: metadata.trigger || "",
        mcpServer: metadata.mcpServer || "",
        mcpTool: metadata.mcpTool || "",
        parameters: metadata.parameters || "",
        examples: content,
      };

      skills.set(skill.id, skill);
      skillLogger.debug(`Skill cargada: ${skill.name} (${skill.id})`);
    } catch (err) {
      skillLogger.error(`Error cargando skill ${file}:`, { error: err.message });
    }
  }

  skillLogger.info(`${skills.size} skills cargadas`);
  return skills;
}

/**
 * Convierte skills a formato LLM (function calling)
 */
export function skillsToLLMFormat(skills) {
  const tools = [];

  for (const [id, skill] of skills) {
    // Parsear parámetros del string YAML a objeto JSON Schema
    const properties = {};
    const required = [];

    if (skill.parameters) {
      for (const line of skill.parameters.split("\n")) {
        const match = line.match(/(\w+):\s*(\w+)(?:\s*\(([^)]+)\))?/);
        if (match) {
          const [, name, type, constraints] = match;
          properties[name] = { type: type || "string" };
          if (constraints?.includes("required")) {
            required.push(name);
          }
        }
      }
    }

    tools.push({
      type: "function",
      function: {
        name: `skill__${id}`,
        description: skill.description,
        parameters: {
          type: "object",
          properties,
          required,
        },
      },
    });
  }

  return tools;
}

/**
 * Busca skills por trigger o descripción
 */
export function findMatchingSkills(query, skills) {
  const matches = [];

  for (const [id, skill] of skills) {
    const queryLower = query.toLowerCase();
    const triggerLower = skill.trigger.toLowerCase();
    const descLower = skill.description.toLowerCase();

    // Coincidencia por trigger
    if (triggerLower && queryLower.includes(triggerLower)) {
      matches.push({ skill, confidence: 0.9, reason: `Trigger match: ${skill.trigger}` });
      continue;
    }

    // Coincidencia por palabras clave en descripción
    const descWords = descLower.split(/\s+/);
    const queryWords = queryLower.split(/\s+/);
    const commonWords = queryWords.filter((w) => descWords.includes(w) && w.length > 3);

    if (commonWords.length >= 2) {
      matches.push({
        skill,
        confidence: 0.5 + commonWords.length * 0.1,
        reason: `Keywords match: ${commonWords.join(", ")}`,
      });
    }
  }

  return matches.sort((a, b) => b.confidence - a.confidence);
}
