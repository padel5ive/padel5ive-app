import { getStore } from '@netlify/blobs';
import { Resvg } from '@resvg/resvg-js';
import jpeg from 'jpeg-js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import classicEngine from '../../public/assets/p5-showdown-engine.js';
import teamEngine from '../../public/v097/showdown-engine.js';

export const config = { path: ['/r/*', '/i/*', '/ts/*', '/social/showdown/*'] };

const resultsRoute = /^\/(r|i|ts)\/([A-Za-z0-9_-]{6,32})\/?$/;
const imageRoute = /^\/social\/showdown\/(r|i|ts)\/([A-Za-z0-9_-]{6,32})\.jpg$/;
const classicPage = 'public/results/showdown/index.html';
const teamPage = 'public/results/showdown/v097/index.html';
const assets = resolve('netlify/assets');
const escape = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const name = (value, fallback) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || fallback;
const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function eventDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return '';
  return dateFormat.format(date);
}

function summarize(raw, route) {
  if (raw?.schema !== 'padel5ive-team-showdown-results-v1') return null;
  const engine = route === 'r' ? classicEngine : teamEngine;
  const restored = { ...engine.newState(), ...raw, version: 1, activeWave: 0, finalized: false };
  if (!engine.validateSavedState(restored)) return null;
  const state = engine.migrateLegacySchedule(restored);
  const verdict = engine.verdict(state);
  if (!['champion', 'stage1-champion'].includes(verdict.status) || !['A','B'].includes(verdict.champion)) return null;
  const teams = {
    A: name(state.setup.clubs?.A, 'Team A'),
    B: name(state.setup.clubs?.B, 'Team B')
  };
  return {
    event: name(state.setup.sessionName, 'Team Showdown'),
    teamA: teams.A,
    teamB: teams.B,
    date: eventDate(state.setup.date)
  };
}

function resultMeta(html, origin, route, id, result) {
  const { event, teamA, teamB, date } = result;
  const matchup = teamA + ' vs ' + teamB;
  const title = event + ' · Official Results';
  const description = [matchup, date].filter(Boolean).join(' · ');
  const version = createHash('sha256').update(JSON.stringify(result)).digest('hex').slice(0, 12);
  const image = origin + '/social/showdown/' + route + '/' + id + '.jpg?v=' + version;
  const tags = {
    'og:type': 'website', 'og:site_name': 'PADEL 5IVE', 'og:title': title,
    'og:description': description, 'og:url': origin + '/' + route + '/' + id,
    'og:image': image, 'og:image:secure_url': image, 'og:image:type': 'image/jpeg',
    'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': title + ' · ' + description,
    'twitter:card': 'summary_large_image', 'twitter:title': title,
    'twitter:description': description, 'twitter:image': image
  };
  const metadata = Object.entries(tags).map(([key,value]) =>
    '<meta ' + (key.startsWith('og:') ? 'property' : 'name') + '="' + key + '" content="' + escape(value) + '">').join('\n');
  return html.replace(/<head>([\s\S]*?)<\/head>/, (_, head) => {
    const withoutSocial = head.replace(/<meta\b[^>]*(?:property|name)="(?:og|twitter):[^"]+"[^>]*>/g, '');
    return '<head>' + withoutSocial.replace(/<title>[^<]*<\/title>/, () => '<title>' + escape(title) + '</title>') +
      metadata + '</head>';
  });
}

function cardName(text, maxCharacters, width, maxSize) {
  const chars = Array.from(text);
  const label = chars.length > maxCharacters ? chars.slice(0, maxCharacters - 1).join('') + '…' : text;
  const units = Array.from(label).reduce((sum, char) => sum + (/[MW@]/.test(char) || char.codePointAt(0)>255 ? 1 : 0.66), 0);
  return { label: escape(label), size: Math.floor(Math.min(maxSize, width / units)) };
}

async function resultCard({ event, teamA, teamB, date }) {
  const photo = await readFile(resolve(assets, 'showdown-venue.jpg'), 'base64');
  const label = (text, x, y, width, maxCharacters, maxSize, fill) => {
    const { label, size } = cardName(text, maxCharacters, width, maxSize);
    return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + fill + '">' + label + '</text>';
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
  <defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#08131e" stop-opacity=".63"/><stop offset="1" stop-color="#08131e" stop-opacity=".96"/></linearGradient></defs>
  <rect width="1200" height="630" fill="#101923"/>
  <image width="1200" height="630" xlink:href="data:image/jpeg;base64,${photo}"/>
  <rect width="1200" height="630" fill="url(#shade)"/>
  <g text-anchor="middle" font-family="Liberation Sans" font-weight="700" fill="#f6f4ef">
    <text x="600" y="106" font-size="20" letter-spacing="4.5">PADEL 5IVE · MATCH CONTROL</text>
    <path d="M565 139h70" stroke="#c7a77b" stroke-width="2"/>
    <text x="600" y="232" font-size="78" letter-spacing="-3.4">OFFICIAL RESULTS</text>
    <text x="600" y="284" font-size="27" fill="#dcc196" letter-spacing="4">TEAM SHOWDOWN</text>
    ${label(event,600,391,1050,82,53,'#f6f4ef')}
    ${label(teamA,344,464,440,55,36,'#f6f4ef')}
    <text x="600" y="464" font-size="19" fill="#dcc196">VS</text>
    ${label(teamB,856,464,440,55,36,'#f6f4ef')}
    ${date ? label(date,600,527,1050,60,28,'#dcc196') : ''}
  </g></svg>`;
  const font = { fontFiles: [resolve(assets, 'LiberationSans-Bold.ttf')], loadSystemFonts: false };
  const { pixels, width, height } = new Resvg(svg, { font }).render();
  return jpeg.encode({ data: pixels, width, height }, 84).data;
}

const headers = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow'
};
const readResult = id => getStore('team-showdown-results-v1').get(id, { type: 'json' });

export function createShowdownShareHandler(load = readResult) {
  return async function handler(request) {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    const url = new URL(request.url);
    const image = url.pathname.match(imageRoute);
    const match = image || url.pathname.match(resultsRoute);
    if (!match) return new Response('Results not found', { status: 404, headers });
    const [, route, id] = match;
    let result;
    try {
      result = summarize(await load(id), route);
    } catch (error) {
      console.error('Team Showdown preview data unavailable', error);
    }
    if (image) {
      if (!result) return new Response(null, { status: 404, headers });
      try {
        const thumbnail = await resultCard(result);
        return new Response(request.method === 'HEAD' ? null : thumbnail, { headers: {
          ...headers, 'Content-Type': 'image/jpeg', 'Content-Length': String(thumbnail.byteLength)
        } });
      } catch (error) {
        console.error('Team Showdown preview rendering failed', error);
        return Response.redirect(new URL('/assets/p5-team-showdown-official-results.jpg', url), 302);
      }
    }
    const shell = await readFile(route === 'r' ? classicPage : teamPage, 'utf8');
    const html = result ? resultMeta(shell, url.origin, route, id, result) : shell;
    return new Response(request.method === 'HEAD' ? null : html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  };
}

export default createShowdownShareHandler();
