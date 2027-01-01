import type { SxProps, Theme } from '@mui/material/styles';
import { black } from 'muiTheme';

export const legendTriggerButtonSx = {
  height: '2.5em',
} satisfies SxProps<Theme>;

export const legendIconSx = {
  color: 'white',
  fontSize: '1.5rem',
} satisfies SxProps<Theme>;

/**
 * Floating legend stack — must beat MuiList-root position:relative.
 * Portaled to document.body, outside the nav stacking context. The flood
 * station panel sits at appBar, the nav itself at drawer + 1, so the legend
 * stays under both.
 */
export const legendListSx = ((theme: Theme) => ({
  '&&': {
    position: 'fixed',
    right: '1rem',
    top: 'calc(56px + 16px)',
    overflowX: 'hidden',
    overflowY: 'auto',
    maxHeight: '78vh',
    zIndex: theme.zIndex.appBar - 1,
    pointerEvents: 'auto',
  },
})) satisfies SxProps<Theme>;

export const legendItemPaperSx = {
  '&&': {
    p: '8px',
    width: 180,
    borderRadius: '8px',
  },
} satisfies SxProps<Theme>;

/** h5 grey comes from theme; only reset default margins */
export const legendBodyTextSx = {
  m: 0,
} satisfies SxProps<Theme>;

export const legendCoverageTextSx = {
  mt: '8px',
  mb: 0,
} satisfies SxProps<Theme>;

export const legendItemActionsSx = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  '& .MuiIconButton-root': {
    color: black,
    '&:hover': {
      bgcolor: 'rgba(0, 0, 0, 0.04)',
    },
  },
} satisfies SxProps<Theme>;

const loadingBarBaseSx = {
  '&&': {
    marginTop: '5px',
    marginBottom: '5px',
    height: 2,
  },
} satisfies SxProps<Theme>;

export const loadingBarVisibleSx: SxProps<Theme> = {
  ...loadingBarBaseSx,
  '& .MuiLinearProgress-bar1, & .MuiLinearProgress-bar2': {
    opacity: 0.8,
  },
};

export const loadingBarHiddenSx: SxProps<Theme> = {
  ...loadingBarBaseSx,
  '& .MuiLinearProgress-bar1, & .MuiLinearProgress-bar2': {
    opacity: 0,
  },
};

export const legendGradientSx = {
  root: {
    width: '100%',
    pt: '2px',
    pb: '2px',
  } satisfies SxProps<Theme>,
  bar: {
    height: 12,
    width: '100%',
    borderRadius: '2px',
  } satisfies SxProps<Theme>,
  labels: {
    display: 'flex',
    justifyContent: 'space-between',
    mt: '2px',
  } satisfies SxProps<Theme>,
};

export const legendLinkSx = {
  textDecoration: 'underline',
} satisfies SxProps<Theme>;

export const legendOpacitySliderSx = {
  root: {
    color: '#4CA1AD',
    flexGrow: 1,
    py: '18px',
  } satisfies SxProps<Theme>,
  thumb: {
    bgcolor: '#4CA1AD',
  } satisfies SxProps<Theme>,
  text: {
    color: '#4CA1AD',
    mr: '5px',
    width: 28,
    lineHeight: '36px',
  } satisfies SxProps<Theme>,
  box: {
    bgcolor: 'white',
    width: 172,
    overflow: 'hidden',
  } satisfies SxProps<Theme>,
};
