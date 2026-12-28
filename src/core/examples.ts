import { getLocale, t } from '../i18n';
import { newRequest } from './factories';
import type { ApiRequest, Collection, Environment, Flow, Folder } from './types';

// APIs públicas para practicar (selección basada en ed.team/blog/las-mejores-apis-publicas-para-practicar,
// más una GraphQL y una SOAP para cubrir todos los protocolos). Ids fijos: reinstalar actualiza en vez de duplicar.

export interface ExampleApi {
  id: 'pokeapi' | 'jsonplaceholder' | 'openweather' | 'covid' | 'countries' | 'calculator' | 'marvel';
  name: string;
  docs: string;
  key: 'no' | 'key' | 'hash';
  included: boolean;
}

export const EXAMPLE_APIS: ExampleApi[] = [
  { id: 'pokeapi', name: 'PokéAPI', docs: 'https://pokeapi.co/docs/v2', key: 'no', included: true },
  { id: 'jsonplaceholder', name: 'JSONPlaceholder', docs: 'https://jsonplaceholder.typicode.com/', key: 'no', included: true },
  { id: 'openweather', name: 'OpenWeather', docs: 'https://openweathermap.org/api', key: 'key', included: true },
  { id: 'covid', name: 'COVID Tracking', docs: 'https://covidtracking.com/data/api', key: 'no', included: true },
  { id: 'countries', name: 'Countries (GraphQL)', docs: 'https://countries.trevorblades.com/', key: 'no', included: true },
  { id: 'calculator', name: 'Calculator (SOAP)', docs: 'http://www.dneonline.com/calculator.asmx', key: 'no', included: true },
  { id: 'marvel', name: 'Marvel', docs: 'https://developer.marvel.com/', key: 'hash', included: false },
];

function request(id: string, name: string, patch: Partial<ApiRequest>, protocol: ApiRequest['protocol'] = 'rest'): ApiRequest {
  return { ...newRequest(protocol, name), id: `example-${id}`, ...patch };
}

const PLACEHOLDER = 'https://jsonplaceholder.typicode.com';
const ok = { type: 'statusEquals', expected: 200 } as const;

// Se construyen al instalar (no al cargar el módulo) para usar el idioma activo.
function shared() {
  const pokemon = request('pokemon', t('examples.pokemon'), {
    url: 'https://pokeapi.co/api/v2/pokemon/{{pokemon}}',
    assertions: [ok, { type: 'timeBelow', ms: 2000 }, { type: 'fieldNotNull', path: '$.id' }],
    extractors: [
      { variable: 'pokemon_id', source: 'jsonPath', path: '$.id' },
      { variable: 'pokemon_tipo', source: 'jsonPath', path: '$.types[0].type.name' },
    ],
  });
  const species = request('pokemon-species', t('examples.species'), {
    url: 'https://pokeapi.co/api/v2/pokemon-species/{{pokemon_id}}',
    assertions: [ok],
  });
  const post = request('post', t('examples.post'), {
    url: `${PLACEHOLDER}/posts/1`,
    assertions: [ok],
    extractors: [{ variable: 'user_id', source: 'jsonPath', path: '$.userId' }],
  });
  const author = request('post-author', t('examples.author'), {
    url: `${PLACEHOLDER}/users/{{user_id}}`,
    assertions: [ok, { type: 'fieldNotNull', path: '$.email' }],
  });
  return { pokemon, species, post, author };
}

const folder = (id: string, name: string, requests: ApiRequest[], auth: Folder['auth'] = { type: 'inherit' }): Folder => ({
  id: `example-${id}`,
  name,
  auth,
  folders: [],
  requests,
});

export function exampleCollection(): Collection {
  const { pokemon, species, post, author } = shared();
  return {
    id: 'example-collection',
    name: t('examples.collection'),
    auth: { type: 'none' },
    requests: [],
    folders: [
      folder('pokeapi', 'PokéAPI', [pokemon, species]),
      folder('jsonplaceholder', 'JSONPlaceholder', [
        request('posts', t('examples.posts'), { url: `${PLACEHOLDER}/posts`, query: [{ key: '_limit', value: '5', enabled: true }], assertions: [ok] }),
        post,
        author,
        request('create-post', t('examples.createPost'), {
          method: 'POST',
          url: `${PLACEHOLDER}/posts`,
          body: { type: 'json', content: '{\n  "title": "Hola desde KronoREQ",\n  "body": "Mi primer POST",\n  "userId": 1\n}' },
          assertions: [{ type: 'statusEquals', expected: 201 }],
        }),
      ]),
      // La auth vive en la carpeta: muestra la herencia. Sin clave, la API responde 401.
      folder(
        'openweather',
        t('examples.folderWeather'),
        [
          request('weather', t('examples.weather'), {
            url: 'https://api.openweathermap.org/data/2.5/weather',
            query: [
              { key: 'q', value: 'Santiago', enabled: true },
              { key: 'units', value: 'metric', enabled: true },
              { key: 'lang', value: getLocale(), enabled: true },
            ],
            assertions: [ok],
          }),
        ],
        { type: 'apiKey', key: 'appid', value: '{{openweather_key}}', location: 'query' },
      ),
      folder('covid', t('examples.folderCovid'), [
        request('covid-us', t('examples.covidUs'), { url: 'https://api.covidtracking.com/v1/us/current.json', assertions: [ok] }),
      ]),
      folder('protocols', t('examples.folderProtocols'), [
        request(
          'countries',
          t('examples.country'),
          {
            url: 'https://countries.trevorblades.com/',
            graphql: {
              query: 'query Pais($code: ID!) {\n  country(code: $code) {\n    name\n    capital\n    emoji\n    currency\n    languages { name }\n  }\n}',
              variables: '{\n  "code": "CL"\n}',
            },
            assertions: [ok, { type: 'fieldNotNull', path: '$.data.country.name' }],
            extractors: [{ variable: 'capital', source: 'jsonPath', path: '$.data.country.capital' }],
          },
          'graphql',
        ),
        request(
          'calculator',
          t('examples.sum'),
          {
            url: 'http://www.dneonline.com/calculator.asmx',
            soap: { action: 'http://tempuri.org/Add', version: '1.1' },
            body: {
              type: 'xml',
              content:
                '<?xml version="1.0" encoding="utf-8"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="http://tempuri.org/">\n  <soap:Header/>\n  <soap:Body>\n    <tns:Add>\n      <tns:intA>2</tns:intA>\n      <tns:intB>3</tns:intB>\n    </tns:Add>\n  </soap:Body>\n</soap:Envelope>\n',
            },
            assertions: [ok, { type: 'fieldNotNull', path: '//AddResult' }],
            extractors: [{ variable: 'suma', source: 'xPath', path: '//AddResult' }],
          },
          'soap',
        ),
      ]),
    ],
  };
}

export function exampleEnvironment(): Environment {
  return {
    id: 'example-environment',
    name: t('examples.environment'),
    variables: [
      { key: 'pokemon', value: 'pikachu', enabled: true },
      { key: 'openweather_key', value: '', enabled: true },
    ],
  };
}

export function exampleFlow(): Flow {
  const step = (r: ApiRequest) => ({ id: `step-${r.id}`, request: r, inheritedAuth: [{ type: 'inherit' as const }, { type: 'none' as const }] });
  const { pokemon, species, post, author } = shared();
  return { id: 'example-flow', name: t('examples.flow'), stopOnFailure: true, steps: [post, author, pokemon, species].map(step) };
}

export const FIRST_EXAMPLE_ID = 'example-pokemon';
