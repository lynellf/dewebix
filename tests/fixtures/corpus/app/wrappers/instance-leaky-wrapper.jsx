import { forwardRef, useImperativeHandle, useRef, useEffect } from 'react';
export const Leaky = forwardRef(({ rows }, ref) => {
  const inner = useRef(null);
  useEffect(() => webix.ui({ rows, container: inner.current }), []);
  useImperativeHandle(ref, () => inner.current);
  return <div ref={inner} />;
});
