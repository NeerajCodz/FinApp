import React from 'react';
import type { PropDoc } from '@/lib/catalog';

export function PropsTable({ props, caption }: { props: readonly PropDoc[]; caption: string }) {
  if (props.length === 0) return <p className="sc-muted">No props.</p>;
  return (
    <div className="sc-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="sc-table">
        <caption className="sc-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Prop</th>
            <th scope="col">Type</th>
            <th scope="col">Default</th>
            <th scope="col">Description</th>
          </tr>
        </thead>
        <tbody>
          {props.map((prop) => (
            <tr key={prop.name}>
              <td>
                <code>{prop.name}</code>
                {prop.required ? <span className="sc-req">required</span> : null}
              </td>
              <td>
                <code>{prop.type}</code>
              </td>
              <td>{prop.defaultValue ? <code>{prop.defaultValue}</code> : '—'}</td>
              <td className="sc-muted">{prop.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
