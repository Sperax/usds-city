/**
 * HTML for a resident's inner life: mood and why, wants, the big goal, skills,
 * traits and friends. Pure and DOM-free so it can be tested in Node.
 *
 * Like hud-html.js, nothing here is trusted: `?server=` can point the page at
 * any world server. Text is escaped, numbers are coerced, and ids are only
 * used to look things up in this app's own tables.
 */
import { EMOTIONS, SKILLS, TRAITS } from '../shared/life.js';
import { esc, num } from './hud-html.js';

const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);
const share = (a, b) => Math.max(0, Math.min(100, num(b) > 0 ? (num(a) / num(b)) * 100 : 0));

/** An emotion from this app's own table, or plain "Fine" for anything unknown. */
export const emotionOf = (id) => own(EMOTIONS, id) || EMOTIONS.fine;

function left(h) {
  if (h === null || h === undefined) return '';
  const v = num(h);
  return v >= 1 ? `${Math.round(v)}h` : `${Math.max(1, Math.round(v * 60))}m`;
}

/**
 * @param {object|null} life  from CitySim.lifeOf(), maybe by way of a server
 * @param {(id: string) => string} nameOf
 */
export function lifeHtml(life, nameOf = (id) => id) {
  if (!life || typeof life !== 'object') return '';
  const mood = emotionOf(life.mood);
  const feelings = list(life.feelings, 6);
  const wants = list(life.wants, 5);
  const skills = list(life.skills, 6).filter((s) => own(SKILLS, s.id));
  const people = list(life.people, 5);
  const traits = (Array.isArray(life.traits) ? life.traits.slice(0, 5) : []).map((t) => own(TRAITS, t)).filter(Boolean);
  const steps = list(life.goal?.steps, 6);
  return `
    <div class="mood-now" style="--mood:${mood.color}"><span class="face" aria-hidden="true">${mood.icon}</span><b>${mood.label}</b></div>
    ${feelings.length ? `<ul class="feelings">${feelings.map((f) => {
      const e = emotionOf(f.emotion);
      return `<li style="--mood:${e.color}"><i title="${e.label}"></i>${esc(f.text)}<span>${left(f.hoursLeft)}</span></li>`;
    }).join('')}</ul>` : ''}
    ${traits.length ? `<div class="traits">${traits.map((t) => `<span title="${esc(t.text)}">${t.label}</span>`).join('')}</div>` : ''}
    <h4>Wants</h4>
    ${wants.length ? `<ul class="wants">${wants.map((w) => `<li>${esc(w.text)}${num(w.need) > 1 ? ` <span>${num(w.have)}/${num(w.need)}</span>` : ''}</li>`).join('')}</ul>` : '<div class="empty">Nothing in particular.</div>'}
    ${life.goal?.title ? `<h4>Big goal</h4><div class="goal"><b>${esc(life.goal.title)}</b><ul>${steps.map((s) => `<li class="${s.done === true ? 'done' : ''}">${esc(s.text)}<i><u style="width:${s.done === true ? 100 : share(s.have, s.need)}%"></u></i></li>`).join('')}</ul></div>` : ''}
    ${skills.length ? `<h4>Skills</h4><ul class="skills">${skills.map((s) => `<li>${SKILLS[s.id]}<i><u style="width:${share(s.progress, 1)}%"></u></i><span>${Math.max(0, Math.min(10, Math.floor(num(s.level))))}</span></li>`).join('')}</ul>` : ''}
    ${people.length ? `<h4>Neighbours</h4><ul class="people">${people.map((p) => `<li data-id="${esc(p.id)}"><b>${esc(nameOf(p.id))}</b> ${esc(p.stage)}<span>${num(p.score) > 0 ? '+' : ''}${Math.round(num(p.score))}</span></li>`).join('')}</ul>` : ''}`;
}
