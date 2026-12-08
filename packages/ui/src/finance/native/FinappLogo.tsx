import React from 'react';
import { Image, type ImageSourcePropType, type ImageStyle } from 'react-native';

const logoSources: Record<'primary' | 'admin' | 'transparent', ImageSourcePropType> = {
  primary: require('../../../../../assets/logo/finapp-logo-black-512.png') as ImageSourcePropType,
  admin: require('../../../../../assets/logo/finapp-logo-admin-512.png') as ImageSourcePropType,
  transparent:
    require('../../../../../assets/logo/finapp-logo-transparent-512.png') as ImageSourcePropType,
};

export function FinappLogo({
  size = 32,
  variant = 'primary',
  decorative = false,
}: {
  size?: number;
  variant?: 'primary' | 'admin' | 'transparent';
  decorative?: boolean;
}) {
  const style: ImageStyle = { width: size, height: size, resizeMode: 'contain' };
  return (
    <Image
      source={logoSources[variant]}
      style={style}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : 'Finapp logo'}
    />
  );
}
