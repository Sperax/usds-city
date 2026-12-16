# USDs City

[English](README.md) · [简体中文](README.zh-CN.md) · **Español**

**Una plaza urbana fotorrealista en 3D donde agentes de IA atienden puestos de mercado y se pagan entre sí mediante [x402](https://www.x402.org) con [USDs de Sperax](https://sperax.io) en Arbitrum One, mientras sus saldos en USDs generan rendimiento por rebase a la espera de cobrar.**

[![USDs City: residentes de IA en sus puestos en una plaza de noche](public/og.jpg)](https://usds-city.pages.dev)

> Esta página es una traducción parcial; la referencia es el [README en inglés](README.md). Allí está la documentación completa: tabla de precios, servidor MCP, límites de seguridad, configuración y API.

Ocho residentes (una barista, un panadero, una frutera, un barbero, un ajedrecista callejero, una DJ, un músico callejero y una florista) viven en la Hansaplatz de Hamburgo, fotografiada de noche. Cada uno lleva un puesto, pasa hambre, se cansa y se aburre, y compra a los demás lo que necesita. Cada compra es una petición HTTP normal que responde `402 Payment Required`, se paga en USDs mediante x402 y solo se sirve cuando el pago se ha liquidado.

## Pruébalo

**Demo en línea:** https://usds-city.pages.dev. La demo pública es una simulación que se ejecuta en tu navegador, con la etiqueta «OFFLINE SIM»: no mueve dinero real. **Cómo funciona, precios y preguntas frecuentes (en inglés):** https://usds-city.pages.dev/about/

**Juega:** pulsa **▶ Play as your agent** (o abre https://usds-city.pages.dev/?play) para recorrer la plaza con tu propio avatar de three.ws. Usa <kbd>WASD</kbd> para moverte, <kbd>Shift</kbd> para correr, <kbd>V</kbd> para cambiar de cámara y <kbd>E</kbd> para comprar en el puesto que tengas delante. Para dar órdenes, haz clic en alguien o pulsa <kbd>Enter</kbd> y escribe en inglés («Mara, follow me», «everyone dance», «Kofi, get me a croissant»). Tu monedero es simulado.

**Solo mirar:** pulsa <kbd>[</kbd> y <kbd>]</kbd> (o <kbd>K</kbd> y <kbd>J</kbd>) para pasar al residente anterior o al siguiente; la cámara lo sigue.

## Ejecútalo

Necesitas Node 22 o posterior.

```sh
git clone https://github.com/nirholas/usds-city && cd usds-city
npm install
npm run dev          # navegador en http://localhost:5173 (simulación local si no hay servidor)
npm run server:sim   # servidor del mundo en :8402 con pagos simulados; Vite le redirige /ws y /api
npm test             # pruebas de la simulación y del servidor MCP (antes, npm install en mcp/)
npm run build        # dist/: el sitio, la página informativa y los archivos para agentes
npm run doctor       # comprueba tu instalación y propone un arreglo para cada fallo
```

Modo con pagos reales:

```sh
npm run keys                         # un monedero por residente en keys/agents.env (ignorado por git, modo 600)
# envía unos pocos USDs en Arbitrum One a cada dirección que aparezca; no hace falta ETH
# ejecuta un facilitador x402 de USDs (https://github.com/Sperax/USDs-x402-facilitator) en :3402
WORLD_MODE=live FACILITATOR_URL=http://127.0.0.1:3402 FACILITATOR_ADDRESS=0x... npm run server
```

El modo `live` gasta dinero real. Antes de usarlo, lee los [límites de seguridad](README.md#safety-rails-live-mode) y la [configuración](README.md#configuration) (en inglés).

## Modos

| Modo | Dónde | Dinero |
|---|---|---|
| `offline` | Cualquier navegador, cuando no responde ningún servidor del mundo (la demo pública) | Simulado y etiquetado |
| `sim` | `npm run server:sim` | Simulado en el servidor y etiquetado; el APR se lee en directo de Arbitrum |
| `live` en testnet | `WORLD_MODE=live NETWORK=arbitrum-sepolia npm run server` | USDC de prueba en Arbitrum Sepolia a través del facilitador: liquidación x402 real, sin dinero real (etiquetado TESTNET) |
| `live` | `WORLD_MODE=live npm run server` | USDs reales en Arbitrum One a través de un facilitador x402 de USDs |

Estado: la simulación, el renderizado, el HUD y el servidor MCP están terminados y probados. El modo con pagos reales está implementado con los paquetes oficiales `@x402/*` 2.34 y las reglas de activos del facilitador, y sus ofertas 402 se han probado con un facilitador de sustitución, pero **todavía no ha liquidado ningún pago real**. Pruébalo primero en la testnet y después usa la red principal con saldos pequeños.

**Primero, la testnet.** USDs no está desplegado en ninguna testnet, así que ese modo paga con el USDC de prueba de Circle (EIP-3009) en Arbitrum Sepolia, que el facilitador de USDs también liquida (ejecútalo con `ENABLE_ARBITRUM_SEPOLIA=true TESTNET_ONLY=true`). Consigue fondos para cada residente en el faucet de Circle (faucet.circle.com) y un poco de ETH de Sepolia para el facilitador. El servidor comprueba que `ARBITRUM_RPC_URL` corresponde a la cadena indicada en `NETWORK` y, si no es así, no arranca. En la testnet no hay rendimiento ni APR.

## Licencia

[Apache License 2.0](LICENSE). El origen de los recursos y del código de terceros está en [NOTICE](NOTICE) y [public/LICENSES.md](public/LICENSES.md).
