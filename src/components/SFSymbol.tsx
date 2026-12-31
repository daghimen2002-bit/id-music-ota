import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { IDSFSymbolNativeView } from '../services/nativeV3';

export type SFSymbolWeight =
  | 'ultraLight'
  | 'thin'
  | 'light'
  | 'regular'
  | 'medium'
  | 'semibold'
  | 'bold'
  | 'heavy'
  | 'black';

export type SFSymbolRenderingMode = 'monochrome' | 'hierarchical' | 'multicolor';
export type SFSymbolScale = 'small' | 'medium' | 'large';

export interface SFSymbolProps {
  name: string;
  size?: number;
  weight?: SFSymbolWeight;
  color?: string;
  renderingMode?: SFSymbolRenderingMode;
  scale?: SFSymbolScale;
  style?: StyleProp<ViewStyle>;
  fallback?: React.ReactNode;
}

export const SFSymbol: React.FC<SFSymbolProps> = React.memo(
  ({
    name,
    size = 20,
    weight = 'regular',
    color = '#FFFFFF',
    renderingMode = 'monochrome',
    scale = 'medium',
    style,
    fallback = null,
  }) => {
    if (!IDSFSymbolNativeView) {
      return <>{fallback}</>;
    }
    const boxSize = Math.max(12, Math.round(size * 1.15));
    return (
      <IDSFSymbolNativeView
        pointerEvents="none"
        name={name}
        size={size}
        weight={weight}
        color={color}
        renderingMode={renderingMode}
        scale={scale}
        style={[{ width: boxSize, height: boxSize }, style]}
      />
    );
  },
);
