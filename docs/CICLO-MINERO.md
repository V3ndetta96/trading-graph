# Página «Ciclo minero»

Se abre desde el botón **Páginas** de la barra superior (en el celular: menú ⋮ → Páginas). Es un
gráfico aparte, con su propia configuración guardada: lo que cambies ahí no toca tu gráfico
principal, y al revés. La primera vez se abre con BTCUSDT de Binance en diario, escala logarítmica
y tres indicadores: costo de producción, etapas del ciclo y Hash Ribbons. Funcionan también en 3D, semanal y mensual, y sobre cualquier par de
BTC (por ejemplo, `COINBASE:BTC-USD`, que tiene historia desde 2015).

Son scripts de Pine (`src/pages/mining-scripts.ts`) que leen los datos de minería de
`MINING:` ([DATOS-MACRO.md](DATOS-MACRO.md)). Todos los supuestos se cambian desde la
configuración de cada indicador. Son **estimaciones**, no costos reales ni recomendaciones.

## Costo de producción BTC (sobre el precio)

Tres modelos y la franja que forman entre ellos:

| Línea | Qué calcula |
|---|---|
| **Costo eléctrico (flota media)**, roja | Electricidad para minar un BTC con la eficiencia media de la red |
| **Costo eléctrico (equipos nuevos)**, naranja | Lo mismo con el mejor equipo disponible en cada fecha: el costo de los mineros más eficientes (cota inferior) |
| **Piso por dificultad**, gris | Dificultad / recompensa × la relación precio/dificultad más baja de los últimos 4 años. No usa supuestos de electricidad. Se rompe cuando el precio marca un mínimo nuevo frente a la dificultad |

Cálculo del costo eléctrico: un bloque necesita en promedio `dificultad × 2³²` hashes, así que la
energía por bloque es `eficiencia (J/TH) × dificultad × 2³² / 10¹²` julios, y

`costo por BTC = energía (kWh) × precio de la electricidad (USD/kWh) / recompensa por bloque (BTC)`.

Usa la dificultad y no el hashrate diario porque la dificultad es exacta y el hashrate es una
estimación con mucho ruido. La recompensa (subsidio + comisiones) se promedia en 7 días.

Supuestos por defecto:

- **Electricidad: 0,05 USD/kWh**, el supuesto histórico del índice de consumo de Cambridge (CBECI).
- **Eficiencia media de la flota**: 20 J/TH hoy (estimación de J.P. Morgan para diciembre de
  2025). Hacia atrás se interpola entre 33 J/TH (mayo de 2023) y 89 J/TH (julio de 2018), ambos de
  un estudio de la Universidad de Cambridge, y antes según los equipos de cada época (2000 J/TH a
  comienzos de 2014, 700 en 2015, 300 en 2016, 130 en 2017).
- **Equipos nuevos**: el mejor equipo a la venta en cada fecha: S3 (762 J/TH, 2014), S5 (509),
  S7 (273, 2015), S9 (98, 2016), S17 (45, 2019), S19 (34,5, 2020), S19 XP (21,5, 2022), S21
  (17,5, 2023), S21 XP (13,5, 2024), S23 Hydro (9,5, 2025) y S23 XP Hydro (8,9, 2026).

El roadmap preveía un modelo con el consumo de Cambridge (CBECI). Se reemplazó por el de equipos
nuevos porque el CBECI ya no publica su serie diaria completa en una descarga abierta (los datos
recientes son «a pedido») y su licencia es no comercial.

## Etapas del ciclo (fondo del gráfico)

Colorea el fondo según los meses desde el último halving, con el ritmo de los ciclos anteriores:

| Meses desde el halving | Etapa | Color |
|---|---|---|
| 0 a 12 | Expansión post-halving | verde |
| 12 a 18 | Zona de techo histórica | naranja |
| 18 a 30 | Bajista | rojo |
| 30 hasta el próximo | Acumulación | azul |
| Precio debajo del costo eléctrico de la flota | Capitulación (tiene prioridad) | violeta |

Halvings: 28/11/2012, 9/7/2016, 11/5/2020 y 20/4/2024; el próximo se estima para abril de 2028.
Un cuadro (abajo a la derecha; la ubicación se cambia en la configuración) muestra la etapa actual, los días desde el halving, los días que
faltan para el próximo y la relación precio/costo. Es una lectura de lo que pasó en ciclos
anteriores, no una predicción.

## Hash Ribbons (panel)

Medias de 30 y 60 días del hashrate (EH/s). Con la de 30 debajo de la de 60 (cinta y fondo rojos)
los mineros están apagando equipos: capitulación. El cruce hacia arriba es la recuperación, y la
señal «Compra» aparece cuando además el precio sube (media de 10 días sobre la de 20).

## Bandas de Puell (en «Mis indicadores», no viene puesto)

El múltiplo de Puell compara lo que ganan los mineros con la emisión nueva (subsidio × 144 bloques
× precio) contra su media de 365 días. No viene en la página porque repite lo que ya dicen el costo
de producción y la etapa. Está en **Mis indicadores** (categoría «Ciclo minero») para agregarlo
cuando haga falta, y se dibuja sobre el precio como tres líneas: el precio al que el múltiplo
valdría 0,5 (banda baja, verde), 1 (media) y 4 (banda alta, roja). Debajo de la banda baja los
mineros cobran muy poco: históricamente, zonas de piso. En los últimos ciclos el múltiplo llega
cada vez menos alto en los techos, así que la banda alta casi no se toca: viene apagada, porque además estira la escala del precio, y se enciende en la configuración. En la ventana de datos se
ve el múltiplo del día. Si ya habías abierto la página con el panel de Puell, se quita solo una vez.

## Fuentes

- Datos: API pública de [mempool.space](https://mempool.space/docs/api/rest).
- Eficiencia de la flota 2018 y 2023: Universidad de Cambridge, citado por CoinDesk
  ([«Bitcoin Mining Machine Efficiency Doubled in Five Years»](https://sg.finance.yahoo.com/news/ever-more-efficient-bitcoin-mining-133921912.html)).
- Eficiencia de cada equipo al salir: [historial de equipos ASIC de SimpleMining](https://www.simplemining.io/asic-release-history).
- Electricidad por defecto: metodología del [CBECI](https://ccaf.io/cbnsi/cbeci/methodology).
