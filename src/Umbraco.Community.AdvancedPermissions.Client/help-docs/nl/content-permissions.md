# Inhoudsmachtigingen-editor

Beheer alle machtigingsinvoeren van een gebruikersgroep over de contentboom op één plek.

## Waarvoor het dient

Bepaal precies wat elke gebruikersgroep op elk contentknooppunt mag — en hoe ver elke regel reikt — zonder de alles-of-niets-beperking van de ingebouwde machtigingen van Umbraco.

## Hoe je het gebruikt

1. **Kies een gebruikersgroep** in de werkbalk.
2. **Bekijk de twee vakken.** De **Standaardmachtigingen** vormen de basis voor alle content. De **Specifieke machtigingen** tonen de contentboom, met wat er op elke pagina is ingesteld.
3. **Klik op een pagina** om al haar machtigingen in een zijpaneel te openen. Klik op een cel om direct bij die machtiging uit te komen.
4. **Kies Toestaan, Weigeren of Niet ingesteld** per machtiging onder "Deze pagina". "Pagina’s eronder" staat op "Zelfde als deze pagina"; kies daar alleen iets als het moet afwijken. Het vlaggetje naast een keuze maakt er een Prioriteitsoverschrijving van.
5. **Controleer het resultaat.** Bij elke machtiging zie je het blokje dat straks in de tabel staat, en een zin die zegt wat je keuze doet.
6. Klik op **Toepassen**, en **sla op** als je klaar bent met alle pagina’s.

## Goed om te weten

- **Het vraagteken** naast een machtiging legt uit wat iemand ermee mag.
- **Een streepje** betekent dat daar niets is ingesteld. De pagina volgt de pagina’s erboven, en uiteindelijk de Standaardmachtigingen. Klik erop om de machtiging op deze pagina in te stellen.
- **Alleen pagina’s met regels** beperkt de boom tot de pagina’s waar iets is ingesteld. De grijze pagina’s laten alleen zien waar die staan; klik erop om ook daar machtigingen in te stellen. Met **Regel toevoegen** kies je een andere pagina.
- **Alle machtigingen van deze pagina verwijderen**, onderaan het zijpaneel, haalt alles weg wat op die pagina is ingesteld. De pagina volgt dan weer de pagina’s erboven. Bij de Standaardmachtigingen ontbreekt deze knop: zet een machtiging daar op "Niet ingesteld".

Zie het tabblad **Concepten** voor Toestaan/Weigeren, bereik, de Standaardmachtigingen, de groep Alle gebruikers en Prioriteitsoverschrijving.

## Voorbeelden

**Een knooppunt vergrendelen tegen verwijderen.** Kies de groep Alle gebruikers, open de pagina, en zet Verwijderen op Weigeren onder "Deze pagina" en op Niet ingesteld onder "Pagina’s eronder". Het Weigeren wint voor iedereen, ongeacht hun groepen. Alleen een Prioriteitsoverschrijving op dezelfde pagina kan het opheffen.

**Een uitzondering maken op een breed Toestaan.** Editors hebben Toestaan voor Publiceren op Home, en de pagina’s eronder hebben hetzelfde. Om publiceren in de tak Persberichten te stoppen terwijl elke andere machtiging behouden blijft, zet je alleen Publiceren op Weigeren bij Persberichten.

## Realtime updates

Terwijl je bewerkt, worden wijzigingen die elders zijn opgeslagen live naar dit scherm doorgevoerd.

- Een cel krijgt een **omlijning** wanneer deze door iemand anders is gewijzigd sinds je hem laadde. Een banner vermeldt hoeveel cellen conflicteerden.
- **Opgeslagen waarden laden** vervangt alleen de omlijnde cellen door wat nu is opgeslagen — alles wat je verder hebt gewijzigd blijft ongemoeid.
- **Mijn wijzigingen behouden** sluit de banner en behoudt je bewerkingen op het scherm, maar dat betekent niet dat je wijzigingen gewonnen hebben: de opgeslagen waarden zijn ongewijzigd, en opslaan zal je nog steeds om bevestiging vragen voordat ze worden overschreven.
