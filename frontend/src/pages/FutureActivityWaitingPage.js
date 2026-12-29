import React, { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';
import FutureActivityWaitingList from '../components/FutureActivityWaitingList';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { activitiesAPI, branchesAPI } from '../services/api';

export default function FutureActivityWaitingPage() {
  const { user, selectedBranchId } = useAuth();
  const { language } = useLanguage();
  const [activities, setActivities] = useState([]);
  const [branches, setBranches] = useState([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const branchParams = selectedBranchId && selectedBranchId !== 'all'
      ? { branch_filter: selectedBranchId }
      : {};
    Promise.all([
      activitiesAPI.getAll(branchParams),
      user?.is_admin ? branchesAPI.getAll() : Promise.resolve({ data: [] }),
    ]).then(([activitiesResponse, branchesResponse]) => {
      if (!active) return;
      setActivities(activitiesResponse.data || []);
      setBranches(branchesResponse.data || []);
      setError(false);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [selectedBranchId, user?.is_admin]);

  return <Layout title={language === 'ar' ? 'قائمة انتظار الأنشطة' : 'Activity Waiting List'}>
    <div className="space-y-4">
      {error && <p className="text-sm text-red-700">{language === 'ar' ? 'تعذر تحميل الأنشطة والفروع. أعد تحميل الصفحة.' : 'Could not load activities and branches. Reload the page.'}</p>}
      <FutureActivityWaitingList activities={activities} branches={branches} />
    </div>
  </Layout>;
}
