# Página «Liquidez»: mapas de liquidaciones

Se abre desde **Página → Liquidez** (`?pagina=liquidez`). Arranca con BTCUSDT.P de Binance en
1 hora, sin volumen y con el mapa estimado detrás de las velas. Los dos mapas están en
**Indicadores → Liquidez** y sirven para cualquier gráfico de BTC, ETH o SOL.

Un mapa de liquidaciones marca los precios donde se cerrarían a la fuerza muchas posiciones
apalancadas. El precio suele ir a buscar esas zonas: al tocarlas, las liquidaciones empujan el
movimiento y después muchas veces se agota. Las zonas brillantes **arriba** del precio son de
cortos (si sube, se liquidan y compran); las de **abajo** son de largos.

## Mapa de liquidaciones (estimado)

Se calcula en el navegador, vela por vela, sin servidor:

1. Cada aumento del interés abierto de Binance se toma como posiciones nuevas, abiertas al precio
   típico de la vela (máximo + mínimo + cierre, dividido por 3) y repartidas entre las velas según su volumen.
2. Se reparten entre largos y cortos (60/40 hacia el lado de la vela, o 50/50) y entre
   apalancamientos de 5×, 10×, 25×, 50× y 100× (pesos 10/25/30/20/15, editables).
3. Cada posición se liquida a `entrada × (1 ∓ 1/apalancamiento ± 0,5 %)` (margen de mantenimiento).
4. Cuando una vela recorre un nivel, ese nivel se borra (ya se liquidó). Las bajas del interés
   abierto cierran posiciones de todos los niveles por igual, y los niveles viejos se apagan con
   una vida media de 10 días (editable).

Es un modelo: muestra **dónde se acumuló apalancamiento**, no posiciones reales. Es el mismo
enfoque de los mapas populares (Coinglass, Hyblock y similares).

Ajustes: pesos de apalancamiento, ver largos y cortos por separado, vida media, colores
(Clásica, Fuego, Largos y cortos), estilo (Suave, Bloques, Elipses), ocultar lo más débil, perfil a
la derecha y las dos líneas del mayor cúmulo arriba y abajo.

## Qué tan lejos del precio se dibuja

Cada vela muestra los niveles a ±20 % de su cierre en 1 h o menos, ±30 % en 4 h y ±50 % en
diario o más. En temporalidades altas el precio recorre mucho, y los niveles que quedan lejos,
como cortos abiertos mucho más arriba, siguen siendo útiles de ver. El modelo incluye 5× para
que haya liquidaciones a un 20 % de la entrada; con solo 10× nada quedaba a más de ~9,5 %. Los
niveles lejanos igual se ven tenues si son viejos: pierden la mitad cada 10 días y bajan cuando
cae el interés abierto.

## Escala de colores

La escala se ajusta a lo que está en pantalla: sus límites salen de las celdas de las velas
visibles y de los precios alrededor, no de todo el historial. Así el contraste se mantiene en
1 o 5 minutos, donde antes casi todo quedaba en la parte alta de la escala. Al mover o hacer zoom,
la escala se recalcula. «Ocultar lo más débil» es el porcentaje de esas celdas visibles que no se pinta.

## Perfil a la derecha

A la derecha de la última vela se dibuja el perfil del momento: cuánto se liquidaría en cada
precio, como dos «montañas» (cortos arriba del precio, largos abajo). Las curvas verde y naranja
son el acumulado desde el precio hacia afuera, es decir, cuánto se liquida en el camino hasta
cada nivel. Los totales de lo visible aparecen junto al precio. Si no hay espacio libre después
de la última vela, el perfil se pega al borde derecho y se dibuja más tenue. Se apaga con
«Perfil de liquidaciones a la derecha».

En temporalidades altas las filas son más anchas (0,12 % del precio en 1 h, 0,2 % en 4 h, 0,4 % en
diario, 0,8 % en semanal) y cada nivel se reparte un poco sobre las filas vecinas, porque las
posiciones reales se abren en un rango de precios y apalancamientos, no en cuatro niveles exactos.
Sin esto, en diario el mapa se veía como rayas finas.

## Liquidaciones reales (Hyperliquid)

En Hyperliquid las posiciones son públicas, cada una con su precio de liquidación. La tarea
programada de GitHub Actions (cada 6 horas) hace esto:

1. Lee el leaderboard público (unas 48 000 cuentas) y toma las 3000 de mayor valor.
2. Pide las posiciones de cada una (`clearinghouseState`), a menos de la mitad del límite de la API.
3. Suma el valor de las posiciones de BTC, ETH y SOL en su precio de liquidación, en tramos de
   alrededor de 0,1 % del precio, separando largos y cortos.
4. Publica `data/hl-liq-<MONEDA>.json` (última foto) y `data/hl-liqhist-<MONEDA>.json` (las
   últimas 120 fotos, unos 30 días), que el gráfico dibuja como columnas.

El título dice qué parte del interés abierto de Hyperliquid cubren esas cuentas. En la prueba
del 19/12/2026, las 300 cuentas más grandes ya tenían el 13,7 % del interés abierto de BTC, y la
cobertura crecía unos 4,5 puntos cada 100 cuentas. Las posiciones sin precio de liquidación (con
margen de sobra) no aparecen. Solo se dibujan niveles a ±30 % del precio (±50 % en diario o más), para no estirar la escala.

**Por qué no en vivo:** la API no da posiciones de muchas cuentas juntas (el pedido por lotes
devuelve error 500) ni la lista de operaciones de todo el mercado, así que leer miles de cuentas
toma varios minutos. Eso lo hace la tarea programada, no el navegador. Binance no publica
posiciones, por eso su mapa solo puede ser estimado.
