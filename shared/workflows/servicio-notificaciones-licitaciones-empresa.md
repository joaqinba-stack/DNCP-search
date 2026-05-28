# Servicio de notificaciones de licitaciones por empresa

Workflow n8n: `servicio-notificaciones-licitaciones-empresa`  
Workflow ID: `sNLicSvcPy202605`  
Stack: `buscador-de-licitaciones-paraguay`  
Horario: diario 07:30, timezone `America/Asuncion`

## Objetivo

Enviar a cada empresa suscrita un correo con licitaciones relevantes segun su rubro, experiencia y palabras clave. El workflow cruza los datos existentes de DNCP y licitaciones no reguladas, calcula coincidencias por cliente y evita reenviar la misma oportunidad al mismo cliente.

## Entradas usadas

- Tabla n8n `csv_rows_target`: datos DNCP.
- Tabla n8n `licitaciones_noguladas_pending`: datos de licitaciones no reguladas ya detectadas.
- Tabla SQL `servicio_notificaciones_clientes`: clientes del servicio.
- Tabla SQL `servicio_notificaciones_envios`: historial anti-duplicados.

## Seguridad operativa

El workflow esta activo, pero no envia correos hasta que exista al menos un cliente con `activo = true` y correo valido. Se deja un cliente demo inactivo para documentar el formato.

## Alta de cliente

Ejemplo desde el contenedor Postgres:

```sql
INSERT INTO servicio_notificaciones_clientes (
  cliente_id,
  empresa,
  contacto_email,
  rubro,
  experiencia,
  keywords,
  min_score,
  max_oportunidades,
  activo
) VALUES (
  'empresa-ejemplo',
  'Empresa Ejemplo SA',
  'licitaciones@empresa.com',
  'software, tecnologia, infraestructura',
  'implementacion de sistemas, soporte tecnico, mantenimiento',
  'licencias, desarrollo, soporte, equipos informaticos',
  2,
  10,
  true
)
ON CONFLICT (cliente_id) DO UPDATE SET
  empresa = EXCLUDED.empresa,
  contacto_email = EXCLUDED.contacto_email,
  rubro = EXCLUDED.rubro,
  experiencia = EXCLUDED.experiencia,
  keywords = EXCLUDED.keywords,
  min_score = EXCLUDED.min_score,
  max_oportunidades = EXCLUDED.max_oportunidades,
  activo = EXCLUDED.activo,
  updated_at = now();
```

## Baja o pausa

```sql
UPDATE servicio_notificaciones_clientes
SET activo = false, updated_at = now()
WHERE cliente_id = 'empresa-ejemplo';
```

## Validaciones realizadas

- La consulta principal fue validada contra la base real.
- Con el cliente demo activado temporalmente en transaccion con rollback, encontro 6 oportunidades.
- La ejecucion CLI del workflow finalizo correctamente con el demo inactivo.
- No se registraron envios ni se dispararon correos durante la validacion.
- n8n respondio `/healthz = 200` luego de activar y reiniciar.

## Respaldo

Export generado en:

`shared/backups/n8n-workflows-20260519-111444-servicio-notificaciones`

Incluye todos los workflows y la credencial local Postgres exportada cifrada por n8n.

