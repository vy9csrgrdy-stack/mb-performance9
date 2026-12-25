const opt = (...a) => a;
module.exports = [
  { title: 'Trening', fields: [
    { name: 'age', label: 'Starost', type: 'number', required: true, min: 18, max: 100 },
    { name: 'height', label: 'Višina (cm) – neobvezno', type: 'number', min: 100, max: 250 },
    { name: 'weight', label: 'Telesna masa (kg) – neobvezno', type: 'number', min: 30, max: 300 },
    { name: 'sport', label: 'Trenutna športna aktivnost', type: 'text', required: true },
    { name: 'goal', label: 'Glavni cilj', type: 'select', required: true, options: opt('Večja moč', 'Mišična masa', 'Zdrava telesna teža', 'Kondicija in vzdržljivost', 'Priprava za šport', 'Splošna zdravstvena vadba') },
    { name: 'experience', label: 'Trening izkušnje', type: 'select', required: true, options: opt('Začetnik', 'Srednje izkušen', 'Napreden') },
    { name: 'per_week', label: 'Koliko treningov na teden želite?', type: 'select', required: true, options: opt('1', '2', '3', '4', '5', '6', '7') },
    { name: 'duration', label: 'Čas na voljo za trening', type: 'select', required: true, options: opt('do 30 min', '30–45 min', '45–60 min', '60–90 min', 'več kot 90 min') },
    { name: 'place', label: 'Kje trenirate?', type: 'select', required: true, options: opt('Doma', 'Fitnes', 'Oboje', 'Zunaj') },
    { name: 'equipment', label: 'Razpoložljiva oprema', type: 'textarea' },
    { name: 'sports_interest', label: 'Kateri športi vas zanimajo?', type: 'text' },
    { name: 'limits', label: 'Omejitve pri vadbi (poškodbe, zdravstvene težave)', type: 'textarea' },
  ]},
  { title: 'Prehrana', fields: [
    { name: 'diet', label: 'Prehranske preference', type: 'select', required: true, options: opt('Brez omejitev', 'Vegetarijanska', 'Veganska', 'Brez glutena', 'Brez laktoze', 'Drugo') },
    { name: 'allergies', label: 'Alergije in intolerance', type: 'textarea' },
    { name: 'dislikes', label: 'Živila, ki jih ne marate', type: 'textarea' },
    { name: 'likes', label: 'Živila, ki jih želite vključiti', type: 'textarea' },
    { name: 'meals', label: 'Koliko obrokov dnevno vam ustreza?', type: 'select', required: true, options: opt('3', '4', '5', '6') },
    { name: 'variety', label: 'Obroki', type: 'select', required: true, options: opt('Preprosti', 'Bolj raznoliki') },
  ]},
];
