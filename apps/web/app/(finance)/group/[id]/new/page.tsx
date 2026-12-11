'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { NewSplitForm } from '../../../split/NewSplitForm';

export default function NewGroupExpensePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <React.Suspense
      fallback={
        <div className="finance-page finance-page--narrow">
          <p className="finance-muted" role="status">
            Opening group expense form…
          </p>
        </div>
      }
    >
      <NewSplitForm fixedGroupId={id} />
    </React.Suspense>
  );
}
