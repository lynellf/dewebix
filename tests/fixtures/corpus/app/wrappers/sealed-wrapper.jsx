import { useEffect, useRef } from 'react';
export function Sealed({ rows }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
