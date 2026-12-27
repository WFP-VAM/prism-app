"""Raster utilility functions for reprojection and calculation."""

import logging
import os
import shutil
import subprocess

import rasterio
import rioxarray
from prism_app.timer import timed
from rasterio.warp import CRS, Resampling, calculate_default_transform, reproject

from .models import FilePath
from .validation import validate_mask_calc_expr

logger = logging.getLogger(__name__)


@timed
def gdal_calc(
    input_file_path,
    mask_file_path,
    output_file_path,
    calc_expr=None,
    nodata="0",
):
    """Utility function to run gdal_calc between two rasters."""
    gdal_calc_path = shutil.which("gdal_calc.py") or "/usr/bin/gdal_calc.py"
    if not os.path.isfile(gdal_calc_path):
        raise FileNotFoundError(
            f"gdal_calc.py not found (looked up via PATH and {gdal_calc_path})"
        )

    # Add a proper default for the calculation expression
    calc_expr = validate_mask_calc_expr(calc_expr or "A*(B==1)")

    # argv, not a shell string. "=" form so a leading "-" in the expression
    # stays a value. stdout matches the previous "> /dev/null".
    cmd = [
        gdal_calc_path,
        "-A",
        str(input_file_path),
        "-B",
        str(mask_file_path),
        f"--outfile={output_file_path}",
        f"--calc={calc_expr}",
        f"--NoDataValue={nodata}",
        "--extent=intersect",
        "--overwrite",
    ]

    logger.debug("Calling gdal_calc.py: %s", cmd)
    # Capture child output instead of letting gdal_calc print a full traceback
    # on recoverable pixel-size mismatch (#1502). Attach stderr to the raised
    # error so unrecovered failures (e.g. the post-reprojection retry) stay
    # diagnosable.
    result = subprocess.run(
        cmd,
        shell=False,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        if detail:
            logger.debug("gdal_calc stderr: %s", detail)
        # Put GDAL text in the exception message: CalledProcessError.__str__
        # omits stderr, and the post-reprojection retry must stay diagnosable.
        message = f"gdal_calc.py failed with exit {result.returncode}"
        if detail:
            message = f"{message}:\n{detail}"
        raise RuntimeError(message)


@timed
def reproj_match(
    infile: FilePath,
    matchfile: FilePath,
    outfile: FilePath,
    resampling_mode=Resampling.sum,
):
    """Reproject a file to match the shape and projection of existing raster.

    Parameters
    ----------
    infile : (string) path to input file to reproject
    matchfile : (string) path to raster with desired shape and projection
    outfile : (string) path to output file tif
    """
    with rasterio.open(infile) as src:
        with rasterio.open(matchfile) as match:
            dst_crs = match.crs
            # calculate the output transform matrix
            dst_transform, dst_width, dst_height = calculate_default_transform(
                src.crs,  # input CRS
                dst_crs,  # output CRS
                match.width,  # match width
                match.height,  # match height
                *match.bounds,  # unpacks input outer boundaries (left, bottom, right, top)
                resolution=match.res,  # ensure matching pixel size
            )

        # set properties for output
        dst_kwargs = src.meta.copy()
        dst_kwargs.update(
            {
                "crs": dst_crs,
                "transform": dst_transform,
                "width": dst_width,
                "height": dst_height,
                "nodata": 0,
            }
        )

        logger.debug(("Coregistered to shape:", dst_height, dst_width))
        logger.debug(("Affine", dst_transform))

        with rasterio.open(outfile, "w+", **dst_kwargs) as dst:
            # iterate through bands and write using reproject function
            for i in range(1, src.count + 1):
                reproject(
                    source=rasterio.band(src, i),
                    destination=rasterio.band(dst, i),
                    src_transform=src.transform,
                    src_crs=src.crs,
                    dst_transform=dst_transform,
                    dst_crs=dst_crs,
                    resampling=resampling_mode,
                )


def calculate_pixel_area(geotiff_file):
    with rasterio.open(geotiff_file) as dataset:
        crs = dataset.crs
        # Get pixel width and height in the CRS units
        _, pixel_width, pixel_height = calculate_default_transform(
            crs, CRS.from_epsg(4326), dataset.width, dataset.height, *dataset.bounds
        )

        # Convert pixel width and height to square kilometers
        area = pixel_width * pixel_height / 1e6

        return area


@timed
def reproject_raster(raster_file: FilePath, dst_crs: str, out_file: FilePath):
    """Reproject a raster file to a new CRS."""
    x_raster = rioxarray.open_rasterio(raster_file, masked=True)
    x_raster.rio.reproject(dst_crs).rio.to_raster(out_file)


def get_raster_crs(raster_file: FilePath):
    """Get the CRS of a raster file."""
    with rasterio.open(raster_file) as src:
        return src.crs
