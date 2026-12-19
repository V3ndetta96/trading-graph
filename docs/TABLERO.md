# Página «Tablero»: la lectura del día

Se abre desde **Página → Tablero** (`?pagina=tablero`). Arranca con BTCUSDT spot de Binance en
diario, con escala logarítmica, sin volumen y con tres indicadores, más el mapa de liquidaciones
estimado detrás del precio. Los tres scripts también están en **Mis indicadores → Liquidez**.

## Lectura del día

Un cuadro (abajo a la izquierda, se puede mover) con una fila por indicador y una columna de lectura:

| Fila | Qué muestra | Cómo se lee |
| --- | --- | --- |
| Costo de producción | Costo eléctrico de la flota media (como en Ciclo minero) y precio / costo | Debajo de 1× es capitulación; de 1× a 1,5× es zona barata; más de 3× es caro |
| Etapa del ciclo | La misma etapa de la página Ciclo minero | Lectura histórica por el tiempo desde el halving |
| Hash Ribbons | Media de 30 días del hashrate contra la de 60 | «Capitulación»: los mineros apagan equipos |
| Funding | Funding agregado de Binance y Hyperliquid, anual | Más de 30 %: exceso de largos; negativo: pagan los cortos |
| Interés abierto | Binance + Hyperliquid, con su variación de 7 días | Sube: entra apalancamiento |
| Stablecoins | Oferta total y su variación de 30 días | Crece: entra dinero nuevo a cripto |
| Liquidez global | M2 de 21 economías + stablecoins, variación de 30 días | Crece: viento a favor para activos de riesgo |
| Liquidaciones | Remite al mapa y al perfil de la derecha | Zonas brillantes: liquidez que el precio puede ir a buscar |

Los derivados son de BTC por defecto; se puede elegir ETH o SOL en la configuración. La
electricidad, la eficiencia y el umbral de funding también se cambian ahí.

## Alertas

Con «Avisar con alertas» (encendido), el cuadro avisa, una vez por vela y solo con datos en vivo:

- cuando el precio cruza el costo de producción, hacia abajo o hacia arriba;
- cuando el funding supera el umbral alto (30 % anual) o pasa a negativo;
- cuando cambia la etapa del ciclo;
- cuando los Hash Ribbons marcan la recuperación de los mineros;
- cuando la variación de 30 días de las stablecoins cambia de signo.

Las alertas llegan como notificación del sistema, con sonido, al registro de Alertas y a la
campana, **solo mientras Trading Graph está abierto** en la página Tablero (no hay servidor). En
diario, la mayoría cambia una vez por día. Se pueden apagar en Alertas → «Notificar también las
alertas de los indicadores».

## Paneles

- **Oferta de stablecoins**: variación de 30 días (columnas) y de 7 días (línea), o la oferta en
  miles de millones de USD. Se puede elegir el total, USDT o USDC.
- **Liquidez global (M2 + stablecoins)**: en billones de USD. «Adelanto (días)» corre la línea a la
  derecha para compararla con el precio de hoy. El M2 se publica una vez por mes, así que la línea
  se mueve sobre todo por los tipos de cambio. Las stablecoins son cerca del 0,2 % del total: pesan
  poco en el nivel, pero sus cambios se ven en su propio panel.

## Velocidad de carga

El Tablero abre con 1000 velas diarias (unos 3 años; al ir hacia atrás se cargan más), porque sus
scripts calculan todas las velas. Además, al abrir cualquier página se piden a la vez todos los
datos que van a usar sus scripts, y los scripts guardados arrancan juntos en lugar de uno por uno.
En la máquina de prueba la página pasó de unos 4 s a unos 2,7 s hasta tener todo dibujado.

