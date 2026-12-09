import React from 'react';
import { Image, type ImageSourcePropType, type ImageStyle } from 'react-native';

import primaryLogo from '../../../../../assets/logo/finapp-logo-black-512.png';
import adminLogo from '../../../../../assets/logo/finapp-logo-admin-512.png';
import transparentLogo from '../../../../../assets/logo/finapp-logo-transparent-512.png';

const logoSources: Record<'primary' | 'admin' | 'transparent', ImageSourcePropType> = {
  primary: primaryLogo,
  admin: adminLogo,
  transparent: transparentLogo,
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
