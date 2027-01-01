//! Microphone rate to the 16 kHz mono the recognizer takes.

use crate::dictation::SAMPLE_RATE;

/// Box-filtered downsampling (linear interpolation when upsampling), fed one
/// block at a time.
pub struct Resampler {
    /// Input samples per output sample.
    step: f64,
    /// Where the next output sample starts, in `buffer`.
    position: f64,
    buffer: Vec<f32>,
}

impl Resampler {
    pub fn new(input_rate: u32) -> Self {
        Self {
            step: f64::from(input_rate.max(1)) / f64::from(SAMPLE_RATE),
            position: 0.0,
            buffer: Vec::new(),
        }
    }

    pub fn push(&mut self, mono: &[f32]) -> Vec<f32> {
        self.buffer.extend_from_slice(mono);
        let mut out = Vec::with_capacity((mono.len() as f64 / self.step) as usize + 1);
        let width = self.step.max(1.0);
        while self.position + width + 1.0 <= self.buffer.len() as f64 {
            let start = self.position;
            out.push(if self.step <= 1.0 {
                let index = start as usize;
                let part = (start - index as f64) as f32;
                self.buffer[index] * (1.0 - part) + self.buffer[index + 1] * part
            } else {
                let end = start + width;
                let mut sum = 0.0;
                let mut at = start;
                while at < end - 1e-9 {
                    let next = (at.floor() + 1.0).min(end);
                    sum += f64::from(self.buffer[at as usize]) * (next - at);
                    at = next;
                }
                (sum / width) as f32
            });
            self.position += self.step;
        }
        let used = (self.position as usize).min(self.buffer.len());
        self.buffer.drain(..used);
        self.position -= used as f64;
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_duration_and_level_across_block_sizes() {
        for rate in [8_000, 16_000, 44_100, 48_000] {
            let mut resampler = Resampler::new(rate);
            let input = vec![0.5_f32; rate as usize];
            let out: Vec<f32> = input.chunks(441).flat_map(|c| resampler.push(c)).collect();
            assert!(
                out.len().abs_diff(SAMPLE_RATE as usize) <= 3,
                "{rate}: {}",
                out.len()
            );
            assert!(out.iter().all(|s| (s - 0.5).abs() < 1e-4), "{rate}");
        }
    }
}
