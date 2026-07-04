import { useEffect, useRef } from 'react';
export function DataEntangled({ rows, proxy }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'data', rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
