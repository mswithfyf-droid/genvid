# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Un equipo pequeño (fyf, Álex, Richard) que gestiona cuentas de Instagram de dos modelos, IBI y Coco. Usan la web en el ordenador para revisar Reels verticales recogidos por scraping manual y decidir qué versión generada se publica.

## Product Purpose
Centro de control: ver los Reels de Drive por modelo, día y cuenta; transformarlos con Higgsfield usando la foto de referencia del modelo; revisar el resultado frente al original; y, al aprobar, sustituir el original en Drive conservándolo en `ANTIGUOS`. Éxito: que el equipo procese los Reels del día sin abrir Drive ni Higgsfield a mano.

## Operating Context
- Drive: `<Modelo>/<Cuenta>/<DD/MM>/*.mp4`. Carpeta IVY = modelo IBI. Referencias en `REFERENCIA <modelo>`.
- Higgsfield por API oficial, saldo en dólares aparte del plan. Cada generación de pago se confirma antes con fyf.
- Por ahora decide una persona (aprobar/rechazar). Más adelante, un revisor automático aprendido de esas decisiones.

## Capabilities and Constraints
- Separar siempre IBI y Coco. El número de cuentas crecerá (ALI 1..n); nada fijo en código.
- Repositorio público: ningún secreto, ID de carpeta ni prompt en el código.
- Pendiente: prompt único (Richard), criterios de calidad (Richard y Álex), estrategia de calendario (Álex), modelo y precio de Higgsfield.

## Brand Commitments
Nombre: genvid. Interfaz en español. Sin identidad visual previa (inferido: herramienta interna, prioriza claridad).

## Evidence on Hand
Sin vídeos reales todavía en las carpetas de día (diciembre 2026). La demo usa datos simulados.
