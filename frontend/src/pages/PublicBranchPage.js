import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useParams } from 'react-router-dom';
import { API_URL } from '../config/api';
import { whatsappChatUrl } from '../utils/whatsapp';

export default function PublicBranchPage() {
  const { tenantSlug, branchId } = useParams();
  const [lang, setLang] = useState('ar');
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const api = useMemo(() => axios.create({ baseURL: API_URL || '', headers: { 'X-Tenant-Slug': tenantSlug || 'default' } }), [tenantSlug]);
  useEffect(() => {
    let current = true;
    api.get(`/api/public/registration/${encodeURIComponent(branchId)}`)
      .then(response => { if (current) setData(response.data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [api, branchId]);
  const ar = lang === 'ar';
  const t = (a, e) => ar ? a : e;
  const branch = data?.branch;
  const name = ar ? branch?.name_ar || branch?.name : branch?.name || branch?.name_ar;
  const academy = data?.academy_name || t('أكاديمية أداء الأبطال', 'Champions Academy');
  const activities = [...new Set((data?.activities || []).map(a => typeof a === 'string' ? a : (ar ? a.name_ar || a.name : a.name || a.name_ar)).filter(Boolean))];
  const registerUrl = `/register/${encodeURIComponent(tenantSlug || 'default')}/${encodeURIComponent(branchId)}`;
  useEffect(() => {
    if (!branch) return;
    document.title = `${name} | ${academy}`;
    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', t(`تعرف على أنشطة ${name}، الموقع وطرق التواصل والتسجيل.`, `Explore activities, location and registration for ${name}.`));
  }, [branch, name, academy, lang]);
  return <main dir={ar ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f4efe4] text-[#0b1c24]">
    <header className="bg-[#06171f] text-white"><div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5"><strong>{academy}</strong><button type="button" className="rounded-full border border-white/40 px-4 py-2 text-sm" onClick={() => setLang(ar ? 'en' : 'ar')}>{ar ? 'English' : 'العربية'}</button></div></header>
    {error ? <div className="mx-auto max-w-6xl px-5 py-20">{t('تعذر تحميل بيانات الفرع.', 'Could not load branch details.')}</div> : !branch ? <div className="mx-auto max-w-6xl px-5 py-20">{t('جارٍ التحميل…', 'Loading…')}</div> : <>
      <section className="bg-[#06171f] text-white"><div className="mx-auto max-w-6xl px-5 py-20 md:py-28"><p className="mb-5 text-sm font-bold tracking-widest text-[#9be7f1]">{t('فرع الأكاديمية', 'ACADEMY BRANCH')}</p><h1 className="max-w-4xl text-5xl font-bold leading-tight md:text-7xl">{name}</h1><p className="mt-6 max-w-2xl text-lg text-white/75">{t('اكتشف الأنشطة المتاحة في الفرع، وتواصل معنا لاختيار البرنامج المناسب.', 'Explore the activities at this branch and contact us to find the right program.')}</p><div className="mt-9 flex flex-wrap gap-3"><Link to={registerUrl} className="rounded-full bg-[#12b2c6] px-7 py-4 font-semibold text-[#04222a]">{t('سجل اهتمامك', 'Register your interest')}</Link>{branch.phone && <a href={whatsappChatUrl(branch.phone)} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/40 px-7 py-4 font-semibold">{t('تواصل عبر واتساب', 'Chat on WhatsApp')}</a>}</div></div></section>
      {(branch.gallery_images || []).length > 0 && <section className="mx-auto max-w-6xl px-5 py-16"><h2 className="text-3xl font-bold">{t('صور من الفرع', 'Branch photos')}</h2><div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{branch.gallery_images.map(url => <img key={url} src={url} alt={name} loading="lazy" className="h-64 w-full rounded-2xl object-cover" />)}</div></section>}
      <section className="mx-auto max-w-6xl px-5 py-16"><p className="text-sm font-bold text-[#0b879b]">{t('الأنشطة', 'ACTIVITIES')}</p><h2 className="mt-3 text-3xl font-bold">{t('ماذا يقدم هذا الفرع؟', 'What does this branch offer?')}</h2>{activities.length ? <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{activities.map(activity => <div key={activity} className="rounded-2xl border border-[#06171f]/10 bg-white p-6 text-lg font-semibold">{activity}</div>)}</div> : <p className="mt-6 text-[#5a6f79]">{t('تواصل معنا لمعرفة البرامج المتاحة حاليًا.', 'Contact us to ask about current programs.')}</p>}</section>
      <section className="bg-white"><div className="mx-auto max-w-6xl px-5 py-16"><h2 className="text-3xl font-bold">{t('زيارة الفرع والتواصل', 'Visit and contact')}</h2><div className="mt-7 flex flex-wrap gap-3">{branch.location_url && <a href={branch.location_url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#06171f] px-6 py-3 font-semibold text-white">{t('افتح الموقع على الخريطة', 'Open map location')}</a>}{branch.phone && <a href={`tel:${branch.phone}`} className="rounded-full border px-6 py-3 font-semibold" dir="ltr">{branch.phone}</a>}</div></div></section>
    </>}
  </main>;
}
