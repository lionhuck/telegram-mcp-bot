---
id: bcra-consulta
name: BCRA Consulta Crediticia
description: Consulta la situación crediticia de una persona o empresa en el Banco Central de la República Argentina (BCRA). Incluye deudas actuales, historial de 24 meses, y cheques rechazados.
trigger: bcra, credito, deuda, cuit, cuil, banco central, situacion crediticia
mcpServer: bcra
mcpTool: bcra_consulta_cuit
parameters:
  cuit: string (required, 11 digits, no dashes)
---

# BCRA Consulta Crediticia

## Descripción

Esta skill permite consultar la situación crediticia completa de una persona o empresa
ante el Banco Central de la República Argentina (BCRA).

## Parámetros

- **cuit**: CUIT, CUIL o CDI de 11 dígitos sin guiones. Ejemplo: 20123456789

## Información que devuelve

1. **Denominación**: Nombre de la persona o empresa
2. **Situación actual**: Estado crediticio actual (0 = sin deuda, 1 = normal, etc.)
3. **Historial 24 meses**: Evolución del crédito en los últimos 2 años
4. **Cheques rechazados**: Causales de cheques rechazados

## Cómo interpretar los resultados

- **situacion = 0**: Sin deudas registradas
- **situacion = 1**: Crédito normal (paga en tiempo y forma)
- **situacion = 2**: Deudor irregular (atraso mayor a 90 días)
- **situacion = 3**: Deudor significativo
- **situacion = 4**: Deudor que merece especial atención
- **situacion = 5**: Deudor en regulación particular

## Ejemplos de uso

Usuario: "Quiero saber si el CUIT 20123456789 tiene deudas"
Skill: bcra_consulta_cuit({ cuit: "20123456789" })

Usuario: "Consultá la situación crediticia de la empresa con CUIL 27123456789"
Skill: bcra_consulta_cuit({ cuit: "27123456789" })

## Restricciones

- Solo funciona con CUITs/CUILs/CDIs argentinos (11 dígitos)
- La información es pública pero sensible
- No almacenar resultados sin consentimiento
- Usar solo con fines legítimos

## Errores comunes

- **CUIT inválido**: Verificar que sean exactamente 11 dígitos numéricos
- **Sin información**: El CUIT no tiene deudas registradas en BCRA
- **API error**: El servicio del BCRA puede estar temporalmente no disponible
