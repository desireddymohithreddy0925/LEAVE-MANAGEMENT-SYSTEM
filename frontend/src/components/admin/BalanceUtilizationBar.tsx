import React from 'react';
import { Box, LinearProgress, Stack, Typography } from '@mui/material';

interface BalanceUtilizationBarProps {
  total: number;
  used: number;
  available: number;
}

export const BalanceUtilizationBar: React.FC<BalanceUtilizationBarProps> = ({
  total,
  used,
  available,
}) => {
  const safeTotal = Math.max(total, 0);
  const pct = safeTotal > 0 ? Math.min(Math.round((used / safeTotal) * 100), 100) : 0;
  const barColor = pct >= 85 ? '#8C2D2D' : pct >= 60 ? '#8C6B1C' : '#235A36';

  return (
    <Box sx={{ minWidth: 140 }}>
      <Stack direction="row" justifyContent="space-between" spacing={1} sx={{ mb: 0.5 }}>
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#181A1D' }}>
          {available} left
        </Typography>
        <Typography variant="caption" sx={{ color: '#6B7280' }}>
          {used}/{safeTotal} used ({pct}%)
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={pct}
        sx={{
          height: 6,
          borderRadius: 3,
          backgroundColor: '#EAE6DF',
          '& .MuiLinearProgress-bar': {
            backgroundColor: barColor,
            borderRadius: 3,
          },
        }}
      />
    </Box>
  );
};

export default BalanceUtilizationBar;
