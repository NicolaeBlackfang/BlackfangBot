use modbot_manager::app::App;
use modbot_manager::config;

fn main() -> eframe::Result<()> {
    let settings = config::load(&config::config_path());
    let mut viewport = egui::ViewportBuilder::default()
        .with_inner_size([settings.window_width, settings.window_height])
        .with_min_inner_size([800.0, 600.0]);
    if let (Some(x), Some(y)) = (settings.window_x, settings.window_y) {
        viewport = viewport.with_position([x as f32, y as f32]);
    }

    let options = eframe::NativeOptions {
        viewport,
        persist_window: true,
        ..Default::default()
    };
    eframe::run_native(
        "modbot-manager",
        options,
        Box::new(|_cc| Ok(Box::new(App::new()))),
    )
}
