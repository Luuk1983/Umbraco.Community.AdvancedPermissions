# Documenttype-toegangsweergave

Controleer of een gebruiker of gebruikersgroep een bepaald documenttype op elk punt in de contentboom mag aanmaken — en waarom.

## Waarvoor het dient

Dit is de alleen-lezen tegenhanger van de Documenttype-machtigingeneditor. Kies een onderwerp en een documenttype, en je ziet — knooppunt voor knooppunt — of dat type daar mag worden aangemaakt, volledig opgelost over alle groepen waartoe de gebruiker behoort. Klik op een resultaat om de onderbouwing erachter te zien.

Gebruik het om "waarom kan deze redacteur hier wél een Nieuwsartikel toevoegen en daar niet?" te beantwoorden zonder iets te wijzigen.

## Hoe je het gebruikt

1. **Kies een gebruiker of een gebruikersgroep**, en **kies een documenttype**, in de werkbalk.
2. **Blader door de contentboom.** Elke cel toont of het gekozen type op dat knooppunt mag worden aangemaakt (toegestaan of geweigerd).
3. **Klik op een cel** om de onderbouwing te openen: welke groep de doorslaggevende regel bijdroeg, vanaf welk knooppunt, en of die expliciet was ingesteld of geërfd.

## Goed om te weten

- Een gedimde cel of een **N/A**-cel betekent dat het documenttype op dat knooppunt geen toegestaan onderliggend type is, dus Umbraco zou het daar niet aanbieden, ook al wordt er een regel opgelost.
- Aanmaken is standaard toegestaan, dus een knooppunt zonder regels toont als toegestaan.
- Aanmaken onder een node vereist toegang tot die node. Rijen buiten de startnodes van het onderwerp tonen **geblokkeerde** cellen; de startnodekaart onder de kiezer toont welke startnodes gelden en wie ze heeft ingesteld.

Zie het tabblad **Concepten** voor hoe machtigingen worden opgelost.
