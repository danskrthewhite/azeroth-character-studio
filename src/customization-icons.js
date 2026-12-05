const SVG='http://www.w3.org/2000/svg';
const icons={
 face:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
 hair:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.2 8.2 20 20M8.2 15.8 20 4M14 14l6 6"/>',
 jewelry:'<path d="m3 8 4-5h10l4 5-9 13Z M3 8h18M7 3l5 18 5-18"/>',
 markings:'<path d="m14 6 4-4 4 4-10 10-4-4Z M8 12c-6 0-3 6-7 9 5 0 10 0 11-5"/>',
 special:'<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z M20 2v4M18 4h4"/>',
 other:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
export function categoryIconName(category){
 const name=String(category).toLowerCase();
 if(/tattoo|marking|scar|paint|pattern/.test(name))return 'markings';
 if(/jewel|pierc|accessor|ornament/.test(name))return 'jewelry';
 if(/hair|beard|groom/.test(name))return 'hair';
 if(/face|body|skin|eye/.test(name))return 'face';
 if(/special|racial|form|feature/.test(name))return 'special';
 return 'other';
}
export function categoryIcon(category){
 const svg=document.createElementNS(SVG,'svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 svg.innerHTML=icons[categoryIconName(category)];
 return svg;
}
