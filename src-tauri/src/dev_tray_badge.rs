//! Applies the suite dev marker to the tray icon in debug builds only.
//!
//! Geometry matches SUITE-BRANDING.md: an amber disc (#FFB74D) with an opaque
//! dark halo (#0B1220) centered at (0.19 * size, 0.19 * size), halo radius
//! 0.19 * size and dot radius 0.125 * size.

#[cfg(debug_assertions)]
pub fn apply(image: tauri::image::Image<'_>) -> tauri::image::Image<'static> {
    const AMBER: [u8; 3] = [255, 183, 77];
    const HALO: [u8; 3] = [11, 18, 32];

    let w = image.width();
    let h = image.height();
    let mut rgba = image.rgba().to_vec();
    let cx = w as f32 * 0.19;
    let cy = h as f32 * 0.19;
    let halo_r = w as f32 * 0.19;
    let dot_r = w as f32 * 0.125;
    let min_x = ((cx - halo_r - 2.0).floor().max(0.0)) as u32;
    let max_x = ((cx + halo_r + 3.0).ceil().min(w as f32)) as u32;
    let min_y = ((cy - halo_r - 2.0).floor().max(0.0)) as u32;
    let max_y = ((cy + halo_r + 3.0).ceil().min(h as f32)) as u32;

    for y in min_y..max_y {
        for x in min_x..max_x {
            let d = ((x as f32 + 0.5 - cx).powi(2) + (y as f32 + 0.5 - cy).powi(2)).sqrt();
            let (color, coverage) = if d <= dot_r {
                (AMBER, (dot_r + 0.5 - d).clamp(0.0, 1.0))
            } else if d <= halo_r {
                (HALO, (halo_r - d).clamp(0.0, 1.0))
            } else {
                continue;
            };
            let a = (coverage * 255.0).round() as u8;
            if a == 0 {
                continue;
            }
            let i = ((y * w + x) * 4) as usize;
            if a == 255 {
                rgba[i..i + 4].copy_from_slice(&[color[0], color[1], color[2], 255]);
            } else {
                let inv = 255 - a;
                for c in 0..3 {
                    rgba[i + c] =
                        ((color[c] as u16 * a as u16 + rgba[i + c] as u16 * inv as u16) / 255) as u8;
                }
                rgba[i + 3] = rgba[i + 3].max(a);
            }
        }
    }

    tauri::image::Image::new_owned(rgba, w, h)
}
