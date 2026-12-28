# Documenttype-machtigingeneditor

Bepaal welke documenttypen een gebruikersgroep mag aanmaken, en waar in de contentboom.

## Waarvoor het dient

In Umbraco stel je de toegestane onderliggende typen van een documenttype in, maar die keuze geldt voor iedereen. Deze editor gaat verder: hij bepaalt *per gebruikersgroep* of een documenttype onder een knooppunt mag worden aangemaakt. Zo kan de ene groep "Nieuwsartikel"-pagina's onder een sectie toevoegen terwijl de andere groep dat niet kan — zonder het documenttype zelf te wijzigen.

Aanmaken is standaard toegestaan (overal waar Umbraco's eigen toegestane onderliggende typen dat toelaten). Deze editor is een **filter, geen toekenning** en werkt daarmee anders dan de boomgebaseerde rechten: hij beperkt alleen de documenttypen die Umbraco al aanbiedt. Je voegt een **Weigeren** toe om een type voor een groep weg te nemen, of een **Toestaan** om het te behouden — maar een Toestaan laat nooit een type verschijnen dat Umbraco daar niet al als onderliggend type toestaat.

## Hoe je het gebruikt

1. **Kies een gebruikersgroep** en **kies een documenttype** in de werkbalk. Beide zijn nodig voordat de tabel laadt.
2. **Bekijk de twee vakken.** De **Standaardmachtigingen** vormen de basis voor de hele site. De **Specifieke machtigingen** tonen de contentboom, met wat er op elke pagina is ingesteld.
3. **Klik op een cel** in de kolom Invoegen om het bereikdialoogvenster te openen.
4. **Kies Toestaan, Weigeren of Niet ingesteld** voor dit knooppunt — en, als onderliggende moeten afwijken, een aparte status voor hen. Markeer eventueel Prioriteitsoverschrijving.
5. **Sla** je wijzigingen op.

## Goed om te weten

- **Een streepje** betekent dat er op die pagina niets is ingesteld: die volgt de pagina’s erboven, en uiteindelijk de Standaardmachtigingen.
- Deze editor laat niet zien of Umbraco het documenttype zelf onder een pagina toestaat. De **Documenttype-toegangsweergave** doet dat wel.
- Omdat aanmaken standaard is toegestaan, voeg je meestal **Weigeren** toe om specifieke typen te vergrendelen. Een **Toestaan** behoudt alleen een type dat Umbraco daar al toestaat (of wint het terug met Prioriteitsoverschrijving) — het kan geen type toevoegen dat sowieso geen geldig onderliggend type is.

Zie het tabblad **Concepten** voor Toestaan/Weigeren, bereik, de Standaardmachtigingen, de groep Alle gebruikers en Prioriteitsoverschrijving.
