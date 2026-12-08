# Supabase: Fase 0 y Fase 1 (autenticación del portal)

Estado al 8 de diciembre de 2026: **la Etapa A está aplicada en el proyecto de desarrollo** `mxszfrqowcvfjxiqrrrv` (las cuatro migraciones, la corrección 0500 y la protección del Owner 0600, con su historial). El primer Owner está registrado y ya accedió con TOTP (aal2). No se ha desplegado.

## Modos del portal (`ADMIN_DATA_SOURCE`)

| Entorno | Valor | Resultado |
|---|---|---|
| `npm run dev` | vacío o `demo` | Demostración: datos ficticios, selector de rol y cambios temporales. |
| `npm run dev` | `supabase` | Acceso real: Supabase Auth + MFA (TOTP). |
| Producción | `supabase` | Acceso real. |
| Producción | vacío o `demo` | Portal deshabilitado: todas las rutas `/admin` responden 404. |

La demostración **no puede habilitarse en producción**: se comprueba en `src/lib/admin/data-source.ts`.

**Cambiar de modo:** el modo se fija al compilar, así que hay que reiniciar `npm run dev` o volver a ejecutar `next build`.

## Flujo de acceso en modo Supabase

1. **Proxy** (`src/proxy.ts`). Renueva la sesión con `getClaims()`, que valida el JWT. Si una ruta del portal no tiene sesión, redirige a `/{idioma}/admin/login`. Es una comprobación optimista.
2. **Inicio de sesión** (`/admin/login`). Correo y contraseña con `signInWithPassword` en una Server Action. El mensaje de error es genérico, para no revelar si el correo existe.
3. **Comprobación en servidor** (`src/lib/admin/session.ts`). Se verifica, en este orden:
   1. la identidad, con el JWT verificado;
   2. el perfil en `admin_users`, que RLS solo muestra si la cuenta está activa;
   3. el rol, en `user_roles`;
   4. los permisos, en `role_permissions`;
   5. el nivel de MFA, con el claim `aal`.

   Si la cuenta no está registrada o está desactivada, se cierra la sesión y se muestra: «Tu cuenta no tiene acceso al portal…». Por diseño de RLS, no se distingue entre «no registrada» y «desactivada».
4. **MFA** (`/admin/mfa`).
   - Sin factor verificado: se inscribe TOTP mostrando el código QR y la clave.
   - Con factor: se pide el código.
   - Al verificarse, la sesión pasa a `aal2`.
5. **Portal**. El layout `(portal)` repite la comprobación completa en el servidor. Solo con `aal2` se muestra el portal.
   - Una sesión `aal1` se redirige a la pantalla de MFA.
   - Una cuenta sin acceso ve el aviso correspondiente y ningún dato.
6. **Operaciones futuras**. Cada Server Action del portal debe llamar a `authorizeAdmin(permiso)`, que exige cuenta activa, `aal2` y el permiso. Después, RLS vuelve a comprobarlo en la base.

En esta fase los módulos no están conectados: en modo Supabase el portal muestra «Sesión verificada» y **no** renderiza las pantallas de demostración.

## Qué falta para conectar la Etapa A

Cada paso requiere tu autorización expresa.

### 1. Configuración del proyecto de Supabase (panel)
- **Registro:** desactivar el registro público (*Allow new users to sign up* = off).
- **MFA:** confirmar que TOTP está habilitado (*Authentication → Multi-Factor*).
- **Direcciones:**
  - *Site URL*: la URL del sitio.
  - *Redirect URLs*: `http://localhost:3000` y los dominios de Vercel.
- **Llaves de firma:** usar llaves asimétricas para los JWT (*JWT Signing Keys*). Así `getClaims()` valida el token sin llamar al servidor de Auth; con la llave heredada HS256 hace una llamada de red en cada verificación.
- **API de datos:** el esquema `private` no debe estar entre los esquemas expuestos.
- **Sesiones:** revisar la duración de las sesiones y el tiempo de inactividad.

### 2. Aplicar las migraciones en el proyecto de **desarrollo**
- Están en `supabase/migrations/`. Son una copia exacta de la carpeta recomendada; los SHA-256 se verificaron.
- Hay que aplicarlas en orden con la CLI de Supabase (`npx supabase link` y luego `npx supabase db push`), nunca copiando bloques sueltos.

### 3. Crear el primer Owner (procedimiento controlado)
Ningún paso se ejecuta sin autorización expresa.

1. **Usuario de Auth (panel, lo hace el titular).** En *Authentication → Users → Add user → Create new user*:
   - escribir el correo;
   - definir la contraseña (nadie más la ve ni la guarda);
   - marcar *Auto Confirm User*.

   No se usa la invitación por correo, porque la app aún no tiene una pantalla para aceptarla. El registro público está desactivado, pero el panel sigue pudiendo crear usuarios.
2. **Perfil y rol.** Ejecutar `docs/sql/owner-inicial.sql` en el editor SQL, después de sustituir el nombre completo.
   - Es una sola transacción. Comprueba que el usuario existe una sola vez y está confirmado, y que no hay otros administradores.
   - Registra `admin_users` y el rol `owner`.
   - Verifica que el rol tiene los 23 permisos y que `private.has_permission()` los concede.
   - La PARTE 2 del script muestra el resultado.
3. **Protección del Owner.** Migración `20261208000600_owner_guard.sql`, aplicada el 8 de diciembre de 2026 en desarrollo. `docs/sql/propuesta-20261208000600_owner_guard.sql` es la copia revisada y contiene las pruebas P1 a P7.
4. **Comprobar la 0500 con un administrador real.** Ejecutar otra vez `docs/sql/verificacion-20261208000500.sql`; ahora corre la sección D.
5. **Primer acceso.** Iniciar sesión en `/es/admin/login` con `ADMIN_DATA_SOURCE=supabase`, inscribir TOTP y entrar.

### 4. Pruebas con la base real
- Owner sin MFA: se redirige a la pantalla de MFA y no ve el portal.
- Owner con MFA: ve «Sesión verificada», con rol Owner y 23 permisos.
- Usuario de Auth sin perfil en `admin_users`: ve el mensaje de cuenta sin acceso y su sesión se cierra.
- Administrador desactivado (`is_active = false`): ve el mismo mensaje.
- Cerrar sesión: vuelve a la pantalla de acceso y las rutas `/admin` redirigen al login.

## Pendientes y decisiones

- **MFA en RLS (requiere aprobación):** las políticas de la Etapa A no exigen `aal2`.
  - Hoy el portal exige MFA en el servidor.
  - Riesgo: con solo la contraseña de un administrador (sesión `aal1`), alguien podría consultar la API de Supabase directamente con la llave publicable y leer lo que permita RLS.
  - Solución: una migración nueva que añada la comprobación de `aal2` a `private.has_permission()` o a las políticas.
- **Invitar administradores:** requiere `SUPABASE_SECRET_KEY` en un módulo solo de servidor. Todavía no se usa.
- **Política de seguridad de contenido (CSP):** las cookies de sesión de `@supabase/ssr` son legibles desde JavaScript, así que conviene definir la CSP antes de publicar el portal.
- **Módulos (Fase 3):** Tienda, Perfiles fiscales, Tipo de cambio y lectura de Usuarios ya tienen tablas en la Etapa A. El resto necesita sus migraciones.
- **Tipos de la base:** generar `src/types/database.ts` con la CLI cuando la Etapa A esté aplicada.
