import React, { useRef } from 'react';
import { motion, useSpring, useTransform, type MotionValue } from 'framer-motion';

interface DockMagItemProps {
  mouseX: MotionValue<number>;
  disabled?: boolean;
  maxScale?: number;
  distanceRadius?: number;
  className?: string;
  children: React.ReactNode;
}

export const DockMagItem: React.FC<DockMagItemProps> = ({
  mouseX,
  disabled = false,
  maxScale = 1.26,
  distanceRadius = 115,
  className = '',
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  const distance = useTransform(mouseX, val => {
    if (disabled || !Number.isFinite(val)) return distanceRadius + 50;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return distanceRadius + 50;
    return val - (rect.left + rect.width / 2);
  });

  const targetScale = useTransform(
    distance,
    [-distanceRadius, 0, distanceRadius],
    [1, disabled ? 1 : maxScale, 1]
  );

  const targetY = useTransform(
    distance,
    [-distanceRadius, 0, distanceRadius],
    [0, disabled ? 0 : -6, 0]
  );

  const scale = useSpring(targetScale, {
    stiffness: 420,
    damping: 28,
    mass: 0.42,
  });

  const y = useSpring(targetY, {
    stiffness: 420,
    damping: 28,
    mass: 0.42,
  });

  return (
    <motion.div
      ref={ref}
      className={`dock-mag-item ${className}`.trim()}
      style={{
        scale,
        y,
        transformOrigin: 'bottom center',
        display: 'inline-flex',
        alignItems: 'center',
      }}
    >
      {children}
    </motion.div>
  );
};
